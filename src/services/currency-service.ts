import { restoreBackup, writeEncryptedBackup, type BackupFiles, type ScratchDatabaseOpener } from '@/db/backup';
import { createCurrencyChangeRepository, type AmountSample, type CurrencyChangeCounts } from '@/db/repositories/currency-change-repository';
import { createSettingsRepository } from '@/db/repositories/settings-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { createConverter, largestVanishing, type ConversionRate, type Converter } from '@/domain/money/convert';
import { CURRENCIES, smallestUnitMinor, type CurrencyCode, type CurrencySetting } from '@/domain/money/currency';
import { CURRENCY_HISTORY_LIMIT, SAFETY_COPY_DAYS, SAFETY_SLOTS, type SafetyCopy, type SafetySlot } from '@/domain/money/currency-change';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import { receiptTolerance } from '@/domain/receipt/reconcile';
import { defaultSettings, resolveSettings, type AppSettings } from '@/domain/settings/settings';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/** Where the encrypted copy made before a change is kept (D-208). The Expo implementation is `expo-safety-vault.ts`. */
export interface SafetyVault {
  readonly files: BackupFiles;
  /** Plain path of a slot's file, in the app's private documents. */
  path(slot: SafetySlot): string;
  /** The copy's key lives in the phone's secure storage, never beside the file. */
  readKey(slot: SafetySlot): Promise<string | null>;
  writeKey(slot: SafetySlot, keyHex: string): Promise<void>;
  removeKey(slot: SafetySlot): Promise<void>;
  /** 32 random bytes, hex. */
  randomKeyHex(): Promise<string>;
  scratchPath(): string;
  readonly scratchOpener: ScratchDatabaseOpener;
  readonly appVersion: string;
}

export type CurrencyChange =
  | { readonly kind: 'convert'; readonly to: CurrencyCode; readonly rate: ConversionRate }
  | { readonly kind: 'relabel' | 'start_fresh'; readonly to: CurrencyCode };

export interface CurrencyOverview {
  readonly current: CurrencySetting;
  /** Nothing with an amount is saved: the currency can change at once, with no warning. */
  readonly empty: boolean;
  readonly counts: CurrencyChangeCounts;
  /** The user's own latest entry, to show what each choice does. */
  readonly sample: AmountSample | null;
}

export interface ConversionCheck {
  /** The largest saved amount would no longer fit. */
  readonly tooLarge: boolean;
  /** Entries so small that they would become nothing; they are kept as the smallest amount. */
  readonly raisedEntries: number;
}

export type CurrencyChangeErrorCode =
  /** A scanned receipt is waiting to be saved or discarded. */
  | 'SCAN_OPEN'
  | 'INVALID'
  | 'TOO_LARGE'
  /** Something was saved while the copy was being made. */
  | 'LEDGER_CHANGED'
  | 'COPY_FAILED'
  | 'CHANGE_FAILED'
  | 'COPY_GONE';

/** Messages never hold an amount, a path or a key. In every case the saved amounts are unchanged. */
export class CurrencyChangeError extends Error {
  constructor(
    readonly code: CurrencyChangeErrorCode,
    options?: { cause?: unknown },
  ) {
    super(`Currency change failed: ${code}`, options);
    this.name = 'CurrencyChangeError';
  }
}

export interface CurrencyService {
  overview(): Promise<CurrencyOverview>;
  checkRate(rate: ConversionRate, to: CurrencyCode): Promise<ConversionCheck>;
  /** One transaction: every amount is changed, or nothing is. Makes the safety copy first. */
  change(change: CurrencyChange): Promise<void>;
  /** Entries added, edited or deleted since the change, which going back would lose. */
  touchedSinceChange(): Promise<number>;
  /** Puts the ledger back exactly as it was before the last change. */
  goBack(): Promise<void>;
  /** Removes a copy whose seven days are over, and anything a stopped change left behind. Best effort. */
  sweep(): Promise<void>;
}

export interface CurrencyServiceDeps {
  readonly db: SqlExecutor;
  readonly vault: SafetyVault;
  readonly scanOpen: () => boolean;
  readonly removePhotos: (receiptId: string) => Promise<void>;
  /** Reloads stores that hold ledger data (settings, undo offers). */
  readonly reload: () => Promise<void>;
  readonly clock?: Clock;
}

export function createCurrencyService({ db, vault, scanOpen, removePhotos, reload, clock = systemClock }: CurrencyServiceDeps): CurrencyService {
  const repository = createCurrencyChangeRepository(db);
  // Only values the ledger holds are read here; the language is never used.
  const readSettings = async (executor: SqlExecutor): Promise<AppSettings> =>
    resolveSettings(await createSettingsRepository(executor, clock).readAll(), defaultSettings('en'));
  const isEmpty = async (settings: AppSettings) =>
    settings.openingBalance === null && settings.quickAddItems.length === 0 && settings.shoppingBudgetMinor === null && (await repository.hasNoAmounts());

  const clearSlot = async (slot: SafetySlot) => {
    // The key first: without it the file is unreadable, whatever happens next.
    await vault.removeKey(slot).catch(() => undefined);
    await vault.files.remove(vault.path(slot)).catch(() => undefined);
  };

  /** The change is already saved: a reload that fails must not be reported as a failed change. */
  const reloadQuietly = () => reload().catch(() => undefined);

  async function largest(settings: AppSettings): Promise<number> {
    return Math.max(
      await repository.largestAmount(),
      Math.abs(settings.openingBalance?.amountMinor ?? 0),
      settings.shoppingBudgetMinor ?? 0,
      ...settings.quickAddItems.map((item) => item.defaultAmountMinor),
    );
  }

  async function writeCopy(slot: SafetySlot, at: string): Promise<void> {
    await clearSlot(slot);
    try {
      const keyHex = await vault.randomKeyHex();
      await vault.writeKey(slot, keyHex);
      if ((await vault.readKey(slot)) !== keyHex) throw new Error('Key read-back mismatch');
      await writeEncryptedBackup(db, vault.files, { path: vault.path(slot), passphrase: keyHex, appVersion: vault.appVersion, writtenAt: at });
    } catch (cause) {
      await clearSlot(slot);
      throw new CurrencyChangeError('COPY_FAILED', { cause });
    }
  }

  async function apply(tx: SqlExecutor, change: CurrencyChange, before: AppSettings, copy: SafetyCopy): Promise<void> {
    const rows = createCurrencyChangeRepository(tx);
    const settings = createSettingsRepository(tx, clock);
    const from = before.currency.code;
    if (change.kind === 'start_fresh') {
      const erased = { ...copy, erasedReceiptIds: await rows.receiptIds() };
      await rows.eraseAmounts();
      await settings.write('openingBalance', null);
      await settings.write('quickAddItems', []);
      await settings.write('shoppingBudgetMinor', null);
      await settings.write('currencyHistory', []);
      await settings.write('currencySafetyCopy', erased);
    } else {
      const converter = converterFor(change, from);
      if (converter !== null) {
        await rows.convertAmounts(converter, receiptTolerance(from));
        if (before.openingBalance !== null) {
          await settings.write('openingBalance', { ...before.openingBalance, amountMinor: converter.amount(before.openingBalance.amountMinor) });
        }
        if (before.shoppingBudgetMinor !== null) await settings.write('shoppingBudgetMinor', converter.amount(before.shoppingBudgetMinor));
        await settings.write(
          'quickAddItems',
          before.quickAddItems.map((item) => ({ ...item, defaultAmountMinor: converter.amount(item.defaultAmountMinor) })),
        );
      }
      await rows.setCurrencyColumns(change.to);
      if (change.kind === 'convert') {
        const conversion = { at: copy.at, from, to: change.to, direction: change.rate.direction, rate: change.rate.text };
        await settings.write('currencyHistory', [...before.currencyHistory, conversion].slice(-CURRENCY_HISTORY_LIMIT));
      }
      await settings.write('currencySafetyCopy', copy);
    }
    await rows.forgetHistory();
    await settings.write('currency', { code: change.to, symbol: CURRENCIES[change.to].symbols[0] });
  }

  return {
    async overview() {
      const settings = await readSettings(db);
      return {
        current: settings.currency,
        empty: await isEmpty(settings),
        counts: await repository.counts(),
        sample: await repository.latestEntry(),
      };
    },

    async checkRate(rate, to) {
      const converter = createConverter(rate, to);
      const vanishing = largestVanishing(converter);
      return {
        tooLarge: converter.amount(await largest(await readSettings(db))) > MAX_AMOUNT_MINOR,
        raisedEntries: vanishing === 0 ? 0 : await repository.countEntriesUpTo(vanishing),
      };
    },

    async change(change) {
      if (scanOpen()) throw new CurrencyChangeError('SCAN_OPEN');
      const version = await repository.ledgerVersion();
      const before = await readSettings(db);
      if (before.currency.code === change.to) throw new CurrencyChangeError('INVALID');
      const now = clock();
      const at = toUtcTimestamp(now);

      if (await isEmpty(before)) {
        await db.transaction(async (tx) => {
          if ((await createCurrencyChangeRepository(tx).ledgerVersion()) !== version) throw new CurrencyChangeError('LEDGER_CHANGED');
          await createSettingsRepository(tx, clock).write('currency', { code: change.to, symbol: CURRENCIES[change.to].symbols[0] });
        });
        await reloadQuietly();
        return;
      }

      const converter = converterFor(change, before.currency.code);
      if (converter !== null && converter.amount(await largest(before)) > MAX_AMOUNT_MINOR) throw new CurrencyChangeError('TOO_LARGE');

      const previous = before.currencySafetyCopy;
      const slot: SafetySlot = previous?.slot === 'a' ? 'b' : 'a';
      await writeCopy(slot, at);
      const copy: SafetyCopy = {
        slot,
        kind: change.kind,
        from: before.currency,
        at,
        expiresAt: toUtcTimestamp(new Date(now.getTime() + SAFETY_COPY_DAYS * 86_400_000)),
        erasedReceiptIds: [],
      };
      try {
        await db.transaction(async (tx) => {
          // The copy must hold everything the change touches.
          if ((await createCurrencyChangeRepository(tx).ledgerVersion()) !== version) throw new CurrencyChangeError('LEDGER_CHANGED');
          await apply(tx, change, before, copy);
        });
      } catch (cause) {
        await clearSlot(slot);
        if (cause instanceof CurrencyChangeError) throw cause;
        throw new CurrencyChangeError('CHANGE_FAILED', { cause });
      }
      if (previous !== null) await retire(previous);
      await reloadQuietly();
    },

    async touchedSinceChange() {
      const copy = (await readSettings(db)).currencySafetyCopy;
      return copy === null ? 0 : repository.countEntriesTouchedSince(copy.at);
    },

    async goBack() {
      if (scanOpen()) throw new CurrencyChangeError('SCAN_OPEN');
      const copy = (await readSettings(db)).currencySafetyCopy;
      const key = copy === null ? null : await vault.readKey(copy.slot).catch(() => null);
      if (copy === null || key === null || (await vault.files.sizeOf(vault.path(copy.slot))) === null) throw new CurrencyChangeError('COPY_GONE');
      const receiptsNow = await repository.receiptIds();
      const scratchPath = vault.scratchPath();
      try {
        await restoreBackup(db, vault.files, {
          path: vault.path(copy.slot),
          passphrase: key,
          scratch: { path: scratchPath, keyHex: await vault.randomKeyHex(), opener: vault.scratchOpener },
        });
      } catch (cause) {
        throw new CurrencyChangeError('CHANGE_FAILED', { cause });
      } finally {
        await vault.files.remove(scratchPath).catch(() => undefined);
      }
      await createSettingsRepository(db, clock).write('currencySafetyCopy', null);
      await clearSlot(copy.slot);
      await removeOrphanPhotos(receiptsNow);
      await reloadQuietly();
    },

    async sweep() {
      const copy = (await readSettings(db)).currencySafetyCopy;
      const expired = copy !== null && copy.expiresAt <= toUtcTimestamp(clock());
      if (expired) {
        await createSettingsRepository(db, clock).write('currencySafetyCopy', null);
        await retire(copy);
        await reloadQuietly();
      }
      for (const slot of SAFETY_SLOTS) {
        if (expired || copy?.slot !== slot) await clearSlot(slot);
      }
    },
  };

  /** Drops a copy nothing can go back to any more, with the photos only it still needed. */
  async function retire(copy: SafetyCopy): Promise<void> {
    await clearSlot(copy.slot);
    await removeOrphanPhotos(copy.erasedReceiptIds);
  }

  async function removeOrphanPhotos(receiptIds: readonly string[]): Promise<void> {
    if (receiptIds.length === 0) return;
    const present = new Set(await repository.receiptIds());
    for (const id of receiptIds) if (!present.has(id)) await removePhotos(id);
  }
}

/** Null when no amount changes: "Keep the same numbers", unless the new currency has no cents to keep them in. */
function converterFor(change: CurrencyChange, from: CurrencyCode): Converter | null {
  if (change.kind === 'convert') return createConverter(change.rate, change.to);
  if (change.kind === 'relabel' && smallestUnitMinor(change.to) > smallestUnitMinor(from)) return createConverter({ direction: 'per_old', text: '1' }, change.to);
  return null;
}
