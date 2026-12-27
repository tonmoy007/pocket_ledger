import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createHabitRepository, toAnchor, type HabitRepository } from '@/db/repositories/habit-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { createWalletRepository, type WalletRecord } from '@/db/repositories/wallet-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { normalizeCategoryName } from '@/domain/category/category';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { isAfterCount, type CountAnchor } from '@/domain/habit/money-on-hand';
import { MONEY_PLACE_KINDS, MONEY_PLACE_NAME_MAX, type MoneyPlace, type MoneyPlaceKind } from '@/domain/habit/pocket-check';
import {
  countsAfter,
  transferInputSchema,
  transferSnapshotSchema,
  walletBalances,
  type TransferSnapshot,
  type WalletBalance,
  type WalletTransfer,
} from '@/domain/habit/wallets';
import type { NewTransaction, TransactionType } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

export type WalletErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  /** The transfer changed or was deleted after the screen opened. */
  | 'CHANGED_ELSEWHERE'
  | 'DATE_IN_FUTURE'
  | 'CANNOT_UNDO';

/** Messages are for diagnostics and never contain amounts or names. */
export class WalletError extends Error {
  readonly code: WalletErrorCode;

  constructor(code: WalletErrorCode) {
    super(`Wallet action failed: ${code}`);
    this.name = 'WalletError';
    this.code = code;
  }
}

export interface WalletLine {
  readonly place: MoneyPlace;
  readonly balance: WalletBalance;
}

export interface WalletOverview {
  readonly today: LocalDate;
  readonly wallets: readonly WalletLine[];
  /** Date of the last Pocket Check; null before the first one, when no balance is known. */
  readonly countedOn: LocalDate | null;
  /** Money on hand in none of the wallets shown as counted; null before the first count. */
  readonly elsewhereMinor: number | null;
}

/** One line of a wallet's page; `counts` is false for what the last Pocket Check already covers. */
export type WalletRow =
  | { readonly kind: 'record'; readonly record: WalletRecord; readonly counts: boolean }
  | { readonly kind: 'transfer'; readonly transfer: WalletTransfer; readonly incoming: boolean; readonly other: MoneyPlace | null; readonly counts: boolean };

export interface WalletView {
  readonly today: LocalDate;
  readonly line: WalletLine;
  readonly countedOn: LocalDate | null;
  /** Newest first, at most `WALLET_ROWS`. */
  readonly rows: readonly WalletRow[];
}

export interface WalletChoices {
  readonly places: readonly MoneyPlace[];
  /** The last used wallet for this type, preselected in a new entry; null when none was used yet. */
  readonly suggestedId: string | null;
}

export interface TransferStart {
  readonly today: LocalDate;
  /** Wallets in use, and a removed one the transfer being changed still names. */
  readonly wallets: readonly WalletLine[];
  readonly anchor: CountAnchor | null;
  readonly existing: TransferSnapshot | null;
}

export interface WalletService {
  overview(): Promise<WalletOverview>;
  /** Null when there is no such wallet. */
  wallet(placeId: string): Promise<WalletView | null>;
  /** `billId` prefers the wallet that paid that bill last time. */
  choices(type: TransactionType, billId?: string): Promise<WalletChoices>;
  addWallet(input: { readonly id: string; readonly name: string; readonly kind: MoneyPlaceKind }): Promise<MoneyPlace>;
  /** Brings a removed wallet back, with everything that names it. */
  restoreWallet(placeId: string): Promise<void>;
  transferStart(transferId: string | null): Promise<TransferStart>;
  /** True when the same move on the same day is already saved, such as a message pasted twice. */
  hasSimilarTransfer(move: Pick<WalletTransfer, 'fromPlaceId' | 'toPlaceId' | 'amountMinor' | 'date'>): Promise<boolean>;
  /** Saves or changes a transfer, with what was charged for it as its own expense, in one action. */
  saveTransfer(input: unknown): Promise<{ readonly undoGroupId: string | null }>;
  deleteTransfer(id: string, expectedUpdatedAt: string): Promise<{ readonly undoGroupId: string }>;
  undo(groupId: string): Promise<void>;
}

export interface WalletServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

/** How many entries and transfers a wallet's page lists; the Entries filter shows the rest. */
export const WALLET_ROWS = 50;
/** Where a transfer's charge goes: the user can change it like any entry. */
const CHARGE_CATEGORY_ID = 'cat_other';

async function readAnchor(habit: HabitRepository): Promise<CountAnchor | null> {
  const latest = await habit.latestCheck();
  return latest === null ? null : toAnchor(latest);
}

/** The balance of each of these places today. Exported for the Pocket Check, which shows them beside each field. */
export async function readWalletBalances(db: SqlExecutor, places: readonly MoneyPlace[], today: LocalDate) {
  const habit = createHabitRepository(db);
  const anchor = await readAnchor(habit);
  const counts = new Map(anchor === null ? [] : (await habit.snapshotsOf(anchor.checkId)).map((row) => [row.placeId, row.amountMinor]));
  const moves = anchor === null ? [] : await habit.moves(anchor.asOfDate, today);
  const transfers = anchor === null ? [] : await createWalletRepository(db).transfers(anchor.asOfDate, today);
  return { anchor, ...walletBalances({ places, anchor, counts, moves, transfers, today }) };
}

/** Refuses a wallet that is gone. Returns the id to store. */
export async function checkedWallet(db: SqlExecutor, moneyPlaceId: string | null | undefined): Promise<string | null> {
  if (moneyPlaceId == null) return null;
  if (!(await createWalletRepository(db).isActive(moneyPlaceId))) throw new WalletError('NOT_FOUND');
  return moneyPlaceId;
}

export function createWalletService(deps: WalletServiceDeps): WalletService {
  const clock = deps.clock ?? systemClock;

  async function lines(places: readonly MoneyPlace[], today: LocalDate) {
    const { balances, elsewhereMinor, anchor } = await readWalletBalances(deps.db, places, today);
    return {
      wallets: places.map((place): WalletLine => ({ place, balance: balances.get(place.id) ?? { kind: 'not_counted' } })),
      elsewhereMinor,
      anchor,
    };
  }

  return {
    async overview() {
      const today = toLocalDate(clock());
      const { wallets, elsewhereMinor, anchor } = await lines(await createHabitRepository(deps.db).listPlaces(false), today);
      return { today, wallets, countedOn: anchor?.asOfDate ?? null, elsewhereMinor };
    },

    async wallet(placeId) {
      const today = toLocalDate(clock());
      const places = await createHabitRepository(deps.db).listPlaces(true);
      const place = places.find((item) => item.id === placeId);
      if (place === undefined) return null;
      const { wallets, anchor } = await lines([place], today);
      const repository = createWalletRepository(deps.db);
      const [records, transfers] = [await repository.records(placeId, today, WALLET_ROWS), await repository.transfersOf(placeId, today, WALLET_ROWS)];
      const rows: { readonly date: string; readonly createdAt: string; readonly row: WalletRow }[] = [
        ...records.map((record) => ({
          date: record.date,
          createdAt: record.createdAt,
          row: { kind: 'record' as const, record, counts: anchor !== null && isAfterCount({ ...record, checkId: null }, anchor) },
        })),
        ...transfers.map((transfer) => {
          const incoming = transfer.toPlaceId === placeId;
          const otherId = incoming ? transfer.fromPlaceId : transfer.toPlaceId;
          return {
            date: transfer.date,
            createdAt: transfer.createdAt,
            row: { kind: 'transfer' as const, transfer, incoming, other: places.find((item) => item.id === otherId) ?? null, counts: countsAfter(transfer, anchor, today) },
          };
        }),
      ];
      rows.sort((a, b) => (a.date === b.date ? (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0) : a.date < b.date ? 1 : -1));
      const [line] = wallets;
      if (line === undefined) return null;
      return { today, line, countedOn: anchor?.asOfDate ?? null, rows: rows.slice(0, WALLET_ROWS).map((item) => item.row) };
    },

    async choices(type, billId) {
      const repository = createWalletRepository(deps.db);
      const ofBill = billId === undefined ? null : await repository.lastUsedForBill(billId);
      return { places: await createHabitRepository(deps.db).listPlaces(false), suggestedId: ofBill ?? (await repository.lastUsed(type)) };
    },

    async addWallet(input) {
      const name = normalizeCategoryName(input.name);
      if (name.length === 0 || name.length > MONEY_PLACE_NAME_MAX || !MONEY_PLACE_KINDS.includes(input.kind) || input.id.length === 0) {
        throw new WalletError('INVALID_INPUT');
      }
      const habit = createHabitRepository(deps.db);
      await habit.insertPlace({ id: input.id, name, kind: input.kind }, toUtcTimestamp(clock()));
      const added = (await habit.listPlaces(false)).find((place) => place.id === input.id);
      if (added === undefined) throw new WalletError('NOT_FOUND');
      return added;
    },

    async restoreWallet(placeId) {
      await createHabitRepository(deps.db).setPlaceArchived(placeId, null, toUtcTimestamp(clock()));
    },

    async hasSimilarTransfer({ fromPlaceId, toPlaceId, amountMinor, date }) {
      return (await createWalletRepository(deps.db).transfers(date, date)).some(
        (transfer) => transfer.fromPlaceId === fromPlaceId && transfer.toPlaceId === toPlaceId && transfer.amountMinor === amountMinor,
      );
    },

    async transferStart(transferId) {
      const today = toLocalDate(clock());
      const existing = transferId === null ? null : await createWalletRepository(deps.db).findTransfer(transferId);
      if (transferId !== null && (existing === null || existing.deletedAt !== null)) throw new WalletError('NOT_FOUND');
      const places = (await createHabitRepository(deps.db).listPlaces(true)).filter(
        (place) => place.archivedAt === null || place.id === existing?.fromPlaceId || place.id === existing?.toPlaceId,
      );
      const { wallets, anchor } = await lines(places, today);
      return { today, wallets, anchor, existing };
    },

    async saveTransfer(input) {
      const parsed = transferInputSchema.safeParse(input);
      if (!parsed.success) throw new WalletError('INVALID_INPUT');
      const { charge, expectedUpdatedAt, ...transfer } = parsed.data;
      if (transfer.date > toLocalDate(clock())) throw new WalletError('DATE_IN_FUTURE');
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const repository = createWalletRepository(tx);
        const logs = createActionLogRepository(tx);
        const groupId = deps.newId();
        const current = await repository.findTransfer(transfer.id);
        if (expectedUpdatedAt === null) {
          // The same Save pressed twice: the first one did everything.
          if (current !== null) return { undoGroupId: null };
          await checkedWallet(tx, transfer.fromPlaceId);
          await checkedWallet(tx, transfer.toPlaceId);
          await repository.insertTransfer(transfer, now);
          await logs.insert(
            { id: deps.newId(), entityType: 'wallet_transfer', entityId: transfer.id, actionType: 'create', previous: null, next: { ...transfer, updatedAt: now, deletedAt: null }, groupId },
            now,
          );
          if (charge !== null) {
            const entry: NewTransaction = {
              id: charge.transactionId,
              type: 'expense',
              amountMinor: charge.amountMinor,
              categoryId: CHARGE_CATEGORY_ID,
              merchant: null,
              description: charge.description,
              notes: null,
              transactionDate: transfer.date,
              source: 'manual',
              receiptId: null,
              moneyPlaceId: transfer.fromPlaceId,
            };
            await createTransactionRepository(tx).insert(entry, now);
            await logs.insert({ id: deps.newId(), entityType: 'transaction', entityId: entry.id, actionType: 'create', previous: null, next: entry, groupId }, now);
          }
          return { undoGroupId: groupId };
        }
        if (current === null || current.deletedAt !== null) throw new WalletError('NOT_FOUND');
        if (current.updatedAt !== expectedUpdatedAt) throw new WalletError('CHANGED_ELSEWHERE');
        // A removed wallet may stay on a transfer that already names it; a new choice must be in use.
        const named = [current.fromPlaceId, current.toPlaceId];
        for (const id of [transfer.fromPlaceId, transfer.toPlaceId]) if (!named.includes(id)) await checkedWallet(tx, id);
        await repository.updateTransfer(transfer, now);
        await logs.insert(
          { id: deps.newId(), entityType: 'wallet_transfer', entityId: transfer.id, actionType: 'update', previous: current, next: { ...transfer, updatedAt: now, deletedAt: null }, groupId },
          now,
        );
        return { undoGroupId: groupId };
      });
    },

    async deleteTransfer(id, expectedUpdatedAt) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const repository = createWalletRepository(tx);
        const current = await repository.findTransfer(id);
        if (current === null || current.deletedAt !== null) throw new WalletError('NOT_FOUND');
        if (current.updatedAt !== expectedUpdatedAt) throw new WalletError('CHANGED_ELSEWHERE');
        const groupId = deps.newId();
        await repository.setTransferDeleted(id, now, now);
        await createActionLogRepository(tx).insert(
          { id: deps.newId(), entityType: 'wallet_transfer', entityId: id, actionType: 'delete', previous: current, next: { ...current, updatedAt: now, deletedAt: now }, groupId },
          now,
        );
        return { undoGroupId: groupId };
      });
    },

    async undo(groupId) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const logs = createActionLogRepository(tx);
        if (!(await logs.isGroupUndoable(groupId))) throw new WalletError('CANNOT_UNDO');
        const repository = createWalletRepository(tx);
        const transactions = createTransactionRepository(tx);
        for (const entry of await logs.listGroup(groupId)) {
          if (entry.entityType === 'transaction' && entry.actionType === 'create') {
            const current = await transactions.findSnapshot(entry.entityId);
            if (current === null || current.deletedAt !== null) throw new WalletError('CANNOT_UNDO');
            await transactions.setDeleted(entry.entityId, now, now);
            continue;
          }
          if (entry.entityType !== 'wallet_transfer') throw new WalletError('CANNOT_UNDO');
          const after = transferSnapshotSchema.safeParse(entry.next);
          const current = await repository.findTransfer(entry.entityId);
          if (!after.success || current === null || current.updatedAt !== after.data.updatedAt) throw new WalletError('CANNOT_UNDO');
          if (entry.actionType === 'create') await repository.setTransferDeleted(entry.entityId, now, now);
          else if (entry.actionType === 'delete') await repository.setTransferDeleted(entry.entityId, null, now);
          else {
            const before = transferSnapshotSchema.safeParse(entry.previous);
            if (!before.success || before.data.id !== entry.entityId) throw new WalletError('CANNOT_UNDO');
            await repository.updateTransfer(before.data, now);
          }
        }
        await logs.markGroupUndone(groupId, now);
      });
    },
  };
}
