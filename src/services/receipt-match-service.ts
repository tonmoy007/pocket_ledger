import { createShoppingRepository, type ItemRecord, type ReceiptLineRecord, type ShoppingRepository } from '@/db/repositories/shopping-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { matchLineList } from '@/domain/lines/builtin-list';
import { builtinByName, builtinItem, builtinItems, builtinLabels } from '@/domain/shopping/item-list';
import { itemNameKey } from '@/domain/shopping/item-name';
import { groupBy } from '@/domain/shopping/item-report';
import { guessItem, isClearGuess, isKnownVariant, lineAmount, lineNames, shopCode, type GuessCandidate, type LineNames } from '@/domain/shopping/receipt-line';
import { createItemBook, ShoppingError } from '@/services/shopping-items';
import type { ItemOffer } from '@/services/shopping-service';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/**
 * Receipt lines and items (P5 step 2, D-224 to D-227). A printed name that is exactly a known name
 * is matched by itself, and so is another wording of an item the user confirmed before (D-306);
 * anything else is only guessed and waits for the user's tap. A matched line
 * is one purchase of its item: it joins the user's own tick of the same day or a day away, or stands
 * alone. Nothing here writes an entry or changes a spending total.
 */

/** What the user says a printed name is: an item, a bundled one not used yet, or a new name. */
export type MatchChoice =
  | { readonly kind: 'offer'; readonly itemId: string | null; readonly builtinKey: string | null }
  | { readonly kind: 'name'; readonly name: string }
  /** Not something to follow. Never asked about again, and can still be named later. */
  | { readonly kind: 'leave' };

/** One printed name, with every line it stands for in the receipts shown. */
export interface MatchGroup {
  readonly key: string;
  /** As printed on the newest line. */
  readonly printed: string;
  readonly lines: number;
  readonly totalMinor: number;
  readonly status: 'matched' | 'guess' | 'unknown' | 'left';
  /** The item it is, or the guess. */
  readonly item: ItemOffer | null;
  /** A guess clear enough for "Yes to all" (D-239). */
  readonly clear: boolean;
}

export interface MatchView {
  readonly merchant: string | null;
  readonly boughtOn: LocalDate | null;
  readonly groups: readonly MatchGroup[];
}

export interface ConfirmInput {
  /** The receipt just shopped for: its bought rows leave the list. Null only saves the answers. */
  readonly receiptId: string | null;
  readonly answers: readonly { readonly key: string; readonly choice: MatchChoice }[];
}

export interface Confirmed {
  /** Rows taken off the list because the receipt has them. */
  readonly rows: readonly { readonly id: string; readonly was: 'open' | 'ticked' }[];
  /** The printed names answered now, with what they were before, for Undo. */
  readonly names: readonly {
    readonly key: string;
    /** The answer remembered before, null for "not an item", undefined for none. */
    readonly remembered: string | null | undefined;
    readonly lines: readonly { readonly lineId: string; readonly itemId: string | null }[];
  }[];
}

export interface ReceiptMatchService {
  /** Matches the sure lines of one receipt, or of every receipt. Safe to run again. */
  matchSure(receiptId: string | null): Promise<void>;
  view(receiptId: string | null): Promise<MatchView>;
  /** Printed names no one has answered yet, over all receipts. */
  countOpen(): Promise<number>;
  /** The item of each matched line of a receipt. */
  lineItems(receiptId: string): Promise<ReadonlyMap<string, ItemOffer>>;
  /** The item each typed name stands for, for lines that are not saved yet. Names of no item are left out. */
  itemsByName(names: readonly string[]): Promise<ReadonlyMap<string, ItemOffer>>;
  /** Moves every line with an answered name to its item, remembers it, and clears the bought rows. */
  confirm(input: ConfirmInput): Promise<Confirmed>;
  undoConfirm(confirmed: Confirmed): Promise<void>;
  /**
   * Gives a line an item of its own (D-302), with every other line of its printed name when
   * `wholeName` is set; only then is the name remembered. `undoConfirm` takes it back.
   */
  separate(input: { readonly lineId: string; readonly name: string; readonly wholeName: boolean }): Promise<Confirmed>;
}

export interface ReceiptMatchServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

interface NamedLine {
  readonly line: ReceiptLineRecord;
  readonly names: LineNames;
}

function toOffer(item: ItemRecord): ItemOffer {
  return { key: item.id, itemId: item.id, builtinKey: item.builtinKey, name: item.name, icon: item.icon, itemKind: item.itemKind };
}

/** Lines with their keys. The shop's own code is found per receipt. */
function nameLines(lines: readonly ReceiptLineRecord[]): NamedLine[] {
  const byReceipt = new Map<string, ReceiptLineRecord[]>();
  for (const line of lines) {
    const own = byReceipt.get(line.receiptId);
    if (own === undefined) byReceipt.set(line.receiptId, [line]);
    else own.push(line);
  }
  return [...byReceipt.values()].flatMap((own) => {
    const code = shopCode(own.map((line) => line.name));
    return own.map((line) => ({ line, names: lineNames(line.name, code) }));
  });
}

const wordKind = (word: string) => matchLineList(word)?.kind ?? null;

/** Every item a line can be guessed as: the user's own, then bundled ones not used yet. */
function guessCandidates(items: readonly ItemRecord[], itemNames: ReadonlyMap<string, readonly string[]>): GuessCandidate<ItemOffer>[] {
  const taken = new Set([...itemNames.values()].flat());
  return [
    ...items.map((item) => ({ value: toOffer(item), kind: item.builtinKey === null ? null : (builtinItem(item.builtinKey)?.kind ?? null), names: itemNames.get(item.id) ?? [] })),
    ...builtinItems().flatMap((builtin) => {
      const names = builtinLabels(builtin).flatMap((label) => itemNameKey(label) ?? []);
      if (names.some((name) => taken.has(name))) return [];
      return [{ value: { key: builtin.key, itemId: null, builtinKey: builtin.key, name: null, icon: null, itemKind: builtin.kind }, kind: builtin.kind as string, names }];
    }),
  ];
}

function guessLine(line: ReceiptLineRecord, words: readonly string[], candidates: readonly GuessCandidate<ItemOffer>[]): GuessCandidate<ItemOffer> | null {
  const item = guessItem(words, line.itemKind ?? wordKind(line.name), candidates);
  return item === null ? null : (candidates.find(({ value }) => value === item) ?? null);
}

async function namesByItem(repo: ShoppingRepository): Promise<Map<string, string[]>> {
  const itemNames = new Map<string, string[]>();
  for (const name of await repo.listNames()) {
    const own = itemNames.get(name.itemId);
    if (own === undefined) itemNames.set(name.itemId, [name.nameKey]);
    else own.push(name.nameKey);
  }
  return itemNames;
}

/**
 * Finds the confirmed item a new wording stands for (D-306), or null to ask. An item counts as
 * confirmed once the user said a printed name is it. When the user also gave a clear wording of it
 * to something else ("Onion Local" is its own item), its wordings matter and all are asked.
 */
async function variantFinder(repo: ShoppingRepository, answers: ReadonlyMap<string, string | null>): Promise<(entry: NamedLine) => string | null> {
  const confirmed = new Map<string, Set<string>>();
  for (const [key, itemId] of answers) {
    if (itemId === null) continue;
    const words = confirmed.get(itemId) ?? new Set<string>();
    for (const word of key.split(' ')) words.add(word);
    confirmed.set(itemId, words);
  }
  if (confirmed.size === 0) return () => null;
  const candidates = guessCandidates(await repo.listItems(), await namesByItem(repo));
  const refused = new Map<string, boolean>();
  const isRefused = (itemId: string, candidate: GuessCandidate<ItemOffer>) => {
    const known = refused.get(itemId);
    if (known !== undefined) return known;
    const found = [...answers].some(([key, answer]) => answer !== itemId && isClearGuess(key.split(' '), candidate, wordKind));
    refused.set(itemId, found);
    return found;
  };
  const found = new Map<string, string | null>();
  return ({ line, names }) => {
    const id = JSON.stringify([names.words, line.itemKind]);
    const known = found.get(id);
    if (known !== undefined) return known;
    const candidate = guessLine(line, names.words, candidates);
    const itemId = candidate?.value.itemId ?? null;
    const words = itemId === null ? undefined : confirmed.get(itemId);
    const sure = candidate !== null && itemId !== null && words !== undefined && isKnownVariant(names.words, candidate.names, words) && !isRefused(itemId, candidate);
    found.set(id, sure ? itemId : null);
    return sure ? itemId : null;
  };
}

export function createReceiptMatchService(deps: ReceiptMatchServiceDeps): ReceiptMatchService {
  const clock = deps.clock ?? systemClock;
  const book = createItemBook(deps.newId);

  function write<T>(task: (repo: ShoppingRepository, now: string) => Promise<T>): Promise<T> {
    return deps.db.transaction((tx) => task(createShoppingRepository(tx), toUtcTimestamp(clock())));
  }

  /** Takes a line away from its item. The user's own tick stays; a row the receipt closed opens again. */
  async function detach(repo: ShoppingRepository, lineId: string, now: string): Promise<void> {
    const purchase = await repo.linePurchase(lineId);
    if (purchase === null) return;
    if (purchase.source !== 'receipt') return repo.leaveLine(purchase.id, now);
    await repo.deletePurchase(purchase.id);
    const row = purchase.shoppingItemId === null ? null : await repo.findRow(purchase.shoppingItemId);
    if (row?.state === 'ticked' || row?.state === 'cleared') await book.reopen(repo, row, now);
  }

  async function attach(repo: ShoppingRepository, line: ReceiptLineRecord, item: ItemRecord, now: string): Promise<void> {
    const current = await repo.linePurchase(line.lineId);
    if (current?.itemId === item.id) return;
    await detach(repo, line.lineId, now);
    const facts = { lineId: line.lineId, amount: lineAmount(line.name, line.quantity, item.usualUnit), paidMinor: line.totalMinor - (line.discountMinor ?? 0), merchant: line.merchant };
    // A second line of the same item is the same shopping: same day, no second tick.
    const [sibling] = await repo.purchasesOnReceipt(line.receiptId, item.id);
    const tick = sibling === undefined ? await repo.tickNear(item.id, line.boughtOn) : null;
    if (tick !== null) await repo.joinLine(tick.id, facts, now);
    else await repo.insertLinePurchase({ id: deps.newId(), itemId: item.id, boughtOn: sibling?.boughtOn ?? line.boughtOn }, facts, now);
  }

  /** Returns the lines it matched. */
  async function matchSureLines(repo: ShoppingRepository, receiptId: string | null, now: string): Promise<NamedLine[]> {
    const matched: NamedLine[] = [];
    const open = nameLines(await repo.receiptLines(receiptId ?? undefined)).filter(({ line }) => line.itemId === null);
    if (open.length === 0) return matched;
    const answers = await repo.receiptNames();
    const names = new Map((await repo.listNames()).map((name) => [name.nameKey, name.itemId]));
    const variantOf = await variantFinder(repo, answers);
    for (const entry of open) {
      const { line, names: lineName } = entry;
      if (lineName.key === null) continue;
      const answer = answers.get(lineName.key);
      if (answer === null) continue;
      let item = answer === undefined ? null : await repo.findItem(answer);
      for (const key of item === null ? lineName.exact : []) {
        const owner = names.get(key);
        const builtin = owner === undefined ? builtinByName(key) : null;
        item = owner !== undefined ? await repo.findItem(owner) : builtin !== null ? await book.takeBuiltin(repo, builtin, now) : null;
        if (item !== null) break;
      }
      const variant = item === null ? variantOf(entry) : null;
      if (variant !== null) item = await repo.findItem(variant);
      if (item === null) continue;
      await attach(repo, line, item, now);
      matched.push(entry);
    }
    return matched;
  }

  async function choose(repo: ShoppingRepository, choice: MatchChoice, now: string): Promise<ItemRecord | null> {
    if (choice.kind === 'leave') return null;
    if (choice.kind === 'name') return book.resolveItem(repo, choice.name, now);
    if (choice.itemId !== null) return book.itemOrThrow(repo, choice.itemId);
    const builtin = choice.builtinKey === null ? null : builtinItem(choice.builtinKey);
    return builtin === null ? null : book.takeBuiltin(repo, builtin, now);
  }

  async function answer(repo: ShoppingRepository, lines: readonly NamedLine[], key: string, choice: MatchChoice, now: string): Promise<void> {
    const item = await choose(repo, choice, now);
    await repo.setReceiptName(key, item?.id ?? null, now);
    for (const { line, names } of lines) {
      if (names.key !== key) continue;
      if (item === null) await detach(repo, line.lineId, now);
      else await attach(repo, line, item, now);
    }
  }

  /** Rows this receipt answers: open since before that day and bought now, or ticked and on it. */
  async function clearRows(repo: ShoppingRepository, receiptId: string, now: string): Promise<Confirmed['rows']> {
    const cleared: { id: string; was: 'open' | 'ticked' }[] = [];
    const boughtOn = (await repo.receiptLines(receiptId))[0]?.boughtOn;
    if (boughtOn === undefined) return cleared;
    for (const row of await repo.listRows()) {
      const purchases = await repo.purchasesOnReceipt(receiptId, row.itemId);
      const [first] = purchases;
      if (first === undefined) continue;
      if (row.state === 'ticked') {
        if (!purchases.some((purchase) => purchase.shoppingItemId === row.id)) continue;
        await repo.setRowState(row.id, 'cleared', now);
        cleared.push({ id: row.id, was: 'ticked' });
      } else if (row.state === 'open') {
        // Added after the shopping, or after its tick: it is for the next trip.
        const addedAt = await repo.rowCreatedAt(row.id);
        if (addedAt === null || toLocalDate(new Date(addedAt)) > boughtOn || purchases.some((purchase) => purchase.shoppingItemId !== null)) continue;
        await repo.setRowState(row.id, 'ticked', now);
        await repo.setRowState(row.id, 'cleared', now);
        await repo.setPurchaseRow(first.id, row.id, 'receipt', now);
        cleared.push({ id: row.id, was: 'open' });
      }
    }
    return cleared;
  }

  function buildGroups(lines: readonly NamedLine[], items: readonly ItemRecord[], itemNames: ReadonlyMap<string, readonly string[]>, answers: ReadonlyMap<string, string | null>): MatchGroup[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    let candidates: GuessCandidate<ItemOffer>[] | null = null;
    const guess = (line: ReceiptLineRecord, words: readonly string[]) => {
      candidates ??= guessCandidates(items, itemNames);
      const candidate = guessLine(line, words, candidates);
      return { item: candidate?.value ?? null, clear: candidate !== null && isClearGuess(words, candidate, wordKind) };
    };
    const groups = new Map<string, NamedLine[]>();
    for (const entry of lines) {
      if (entry.names.key === null) continue;
      const own = groups.get(entry.names.key);
      if (own === undefined) groups.set(entry.names.key, [entry]);
      else own.push(entry);
    }
    return [...groups].map(([key, own]) => {
      const first = own[0] as NamedLine;
      const matched = own.map(({ line }) => (line.itemId === null ? undefined : byId.get(line.itemId))).find((item) => item !== undefined);
      const guessed = matched === undefined && answers.get(key) !== null ? guess(first.line, first.names.words) : { item: null, clear: false };
      return {
        key,
        printed: first.line.name,
        lines: own.length,
        totalMinor: own.reduce((sum, { line }) => sum + line.totalMinor, 0),
        status: matched !== undefined ? 'matched' : answers.get(key) === null ? 'left' : guessed.item !== null ? 'guess' : 'unknown',
        item: matched !== undefined ? toOffer(matched) : guessed.item,
        clear: guessed.clear,
      };
    });
  }

  async function groupsOf(repo: ShoppingRepository, lines: readonly ReceiptLineRecord[]): Promise<MatchGroup[]> {
    return buildGroups(nameLines(lines), await repo.listItems(), await namesByItem(repo), await repo.receiptNames());
  }

  return {
    matchSure: (receiptId) =>
      write(async (repo, now) => {
        await matchSureLines(repo, receiptId, now);
      }),

    async view(receiptId) {
      const repo = createShoppingRepository(deps.db);
      const lines = await repo.receiptLines(receiptId ?? undefined);
      const first = receiptId === null ? undefined : lines[0];
      return { merchant: first?.merchant ?? null, boughtOn: first?.boughtOn ?? null, groups: await groupsOf(repo, lines) };
    },

    async countOpen() {
      const repo = createShoppingRepository(deps.db);
      const answers = await repo.receiptNames();
      const keys = new Set<string>();
      for (const line of await repo.receiptLines()) {
        const key = line.itemId === null ? lineNames(line.name, null).key : null;
        if (key !== null && answers.get(key) !== null) keys.add(key);
      }
      return keys.size;
    },

    async lineItems(receiptId) {
      const repo = createShoppingRepository(deps.db);
      const items = new Map((await repo.listItems()).map((item) => [item.id, toOffer(item)]));
      const matched = new Map<string, ItemOffer>();
      for (const line of await repo.receiptLines(receiptId)) {
        const item = line.itemId === null ? undefined : items.get(line.itemId);
        if (item !== undefined) matched.set(line.lineId, item);
      }
      return matched;
    },

    async itemsByName(names) {
      const repo = createShoppingRepository(deps.db);
      const items = new Map((await repo.listItems()).map((item) => [item.id, toOffer(item)]));
      const owners = new Map((await repo.listNames()).map((entry) => [entry.nameKey, entry.itemId]));
      const remembered = await repo.receiptNames();
      const found = new Map<string, ItemOffer>();
      for (const name of new Set(names)) {
        const { key, exact } = lineNames(name, null);
        const itemId = (key === null ? undefined : remembered.get(key)) ?? exact.map((nameKey) => owners.get(nameKey)).find((id) => id !== undefined) ?? null;
        const item = itemId === null ? undefined : items.get(itemId);
        if (item !== undefined) found.set(name, item);
      }
      return found;
    },

    confirm({ receiptId, answers }) {
      return write(async (repo, now) => {
        const lines = nameLines(await repo.receiptLines());
        const remembered = await repo.receiptNames();
        const names = answers.map(({ key }) => ({
          key,
          remembered: remembered.get(key),
          lines: lines.filter((entry) => entry.names.key === key).map(({ line }) => ({ lineId: line.lineId, itemId: line.itemId })),
        }));
        for (const { key, choice } of answers) await answer(repo, lines, key, choice, now);
        // Other wordings these answers settle, on any receipt. They are part of the same Undo.
        const settled = answers.length === 0 ? [] : await matchSureLines(repo, null, now);
        for (const [key, own] of groupBy(settled, (entry) => entry.names.key ?? '')) {
          names.push({ key, remembered: remembered.get(key), lines: own.map(({ line }) => ({ lineId: line.lineId, itemId: null })) });
        }
        const rows = receiptId === null ? [] : await clearRows(repo, receiptId, now);
        return { names, rows };
      });
    },

    separate({ lineId, name, wholeName }) {
      return write(async (repo, now) => {
        const lines = nameLines(await repo.receiptLines());
        const own = lines.find(({ line }) => line.lineId === lineId);
        const key = own?.names.key ?? null;
        if (own === undefined || key === null) throw new ShoppingError('NOT_FOUND');
        const moved = wholeName ? lines.filter(({ names }) => names.key === key) : [own];
        const remembered = (await repo.receiptNames()).get(key);
        const item = await book.resolveItem(repo, name, now);
        if (item.id === own.line.itemId) throw new ShoppingError('NAME_TAKEN');
        if (wholeName) await repo.setReceiptName(key, item.id, now);
        for (const { line } of moved) await attach(repo, line, item, now);
        return { names: [{ key, remembered, lines: moved.map(({ line }) => ({ lineId: line.lineId, itemId: line.itemId })) }], rows: [] };
      });
    },

    undoConfirm({ names, rows }) {
      return write(async (repo, now) => {
        for (const { id, was } of rows) {
          const row = await repo.findRow(id);
          if (row?.state !== 'cleared') continue;
          if (was === 'ticked') await repo.setRowState(id, 'ticked', now);
          else {
            await repo.deleteTick(id);
            await book.reopen(repo, row, now);
          }
        }
        const lines = new Map((await repo.receiptLines()).map((line) => [line.lineId, line]));
        for (const { key, remembered, lines: before } of names) {
          if (remembered === undefined) await repo.deleteReceiptName(key);
          else await repo.setReceiptName(key, remembered, now);
          for (const { lineId, itemId } of before) {
            const line = lines.get(lineId);
            const item = itemId === null ? null : await repo.findItem(itemId);
            if (line === undefined || item === null) await detach(repo, lineId, now);
            else await attach(repo, line, item, now);
          }
        }
      });
    },
  };
}
