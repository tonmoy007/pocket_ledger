import { z } from 'zod';

import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import {
  createShoppingRepository,
  type ItemNameRecord,
  type ItemRecord,
  type ItemUse,
  type ListRow,
  type ShownPurchase,
  type SkipState,
  type TickFacts,
  type ShoppingRepository,
} from '@/db/repositories/shopping-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { DefaultCategoryId } from '@/domain/category/default-categories';
import { addDays, daysBetween, isValidLocalDate, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import { contains } from '@/domain/report/report';
import { addAmounts, ITEM_UNITS, MAX_AMOUNT_BASE, sameKind, type ItemAmount } from '@/domain/shopping/amount';
import { basketEstimate, PRICE_MAX_AGE_DAYS, rowPrice, type BasketEstimate, type RowPrice } from '@/domain/shopping/basket';
import { explainedSpending, groupBy, itemReport, itemReportRange, type ItemReport, type ItemReportPeriod } from '@/domain/shopping/item-report';
import type { ShopNote } from '@/domain/shopping/shops';
import { createShopRepository } from '@/db/repositories/shop-repository';
import { pricesWith } from '@/services/shop-service';
import type { ItemPrices } from '@/domain/shopping/item-prices';
import { isItemIcon } from '@/domain/shopping/item-icons';
import { isItemPicture } from '@/domain/shopping/item-pictures';
import { builtinByName, builtinItem, builtinItems, builtinLabels } from '@/domain/shopping/item-list';
import { cleanItemName, itemNameKey } from '@/domain/shopping/item-name';
import { MAX_ITEMS_AT_ONCE, parseItemInput, resolveAmount, splitItems } from '@/domain/shopping/parse-input';
import { hideUntil, isOften, MAX_SKIPS, overdueDays, quietReason, rhythmOf, suggestState, tripLead, type BoughtOn, type Quiet, type Rhythm } from '@/domain/shopping/rhythm';
import { findSamePair, pairKey } from '@/domain/shopping/similar';
import { matchRank } from '@/domain/suggest/name-match';
import { ENTRY_TEXT_LIMITS } from '@/domain/transaction/manual-entry';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { createItemBook, nameSchema, ShoppingError } from '@/services/shopping-items';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/**
 * The shopping list and its items (P5 step 1, D-216 to D-223). Ticking a row records that the item
 * was bought today; nothing here ever writes a transaction or changes a spending total. An item
 * exists once whatever it is called, and has at most one open row; the database enforces both.
 */
export { ShoppingError } from '@/services/shopping-items';

/** An item as the screens show it. Name and icon are resolved with the app language there. */
export type ItemView = Pick<ItemRecord, 'id' | 'builtinKey' | 'name' | 'icon' | 'itemKind' | 'usualUnit' | 'suggest' | 'buyEveryDays'>;

export interface RowView extends ListRow {
  readonly item: ItemView;
}

export interface ListView {
  readonly open: readonly RowView[];
  readonly ticked: readonly RowView[];
}

export type AddResult =
  | { readonly status: 'added'; readonly rowId: string; readonly item: ItemView }
  /** An open row for this item exists. `more` is what "Add … " would raise it by, if they can be added up. */
  | { readonly status: 'on_list'; readonly row: RowView; readonly more: ItemAmount | null };

export interface AddManyResult {
  readonly addedRowIds: readonly string[];
  readonly alreadyOnList: readonly ItemView[];
}

/** One shopping trip: the day and the shop, if the user named one. */
export interface ShoppingTrip {
  /** Null keeps the day each item was ticked. */
  readonly boughtOn: LocalDate | null;
  readonly merchant: string | null;
  /** What some of the items cost, if the user typed it. A row without one keeps what it had. */
  readonly prices?: readonly { readonly rowId: string; readonly paidMinor: number }[];
}

export interface FinishedTrip {
  readonly rowIds: readonly string[];
  readonly before: readonly TickFacts[];
}

/** A name offered while typing: an item in use, or a bundled one not used yet. */
export interface ItemOffer {
  readonly key: string;
  readonly itemId: string | null;
  readonly builtinKey: string | null;
  readonly name: string | null;
  readonly icon: string | null;
  readonly itemKind: string | null;
}

export interface ItemSummary {
  readonly item: ItemView;
  /** Days bought in the period. */
  readonly times: number;
  /** Of those days, the ones with every price known. */
  readonly pricedTimes: number;
  /** In the period; null when no purchase in it has a price. */
  readonly spentMinor: number | null;
  /** Ever. */
  readonly lastOn: LocalDate | null;
}

export interface ItemsView {
  readonly today: LocalDate;
  /** Most expensive in the period first, then most bought. */
  readonly items: readonly ItemSummary[];
  /** Grocery spending in the period, and how much of it the item prices explain. */
  readonly groceries: { readonly explainedMinor: number; readonly totalMinor: number };
  /** Two items that may be one, or null. One question at a time. */
  readonly question: { readonly keep: ItemView; readonly other: ItemView } | null;
}

export interface OtherName {
  readonly key: string;
  readonly label: string;
  /** The user's own, so it can be corrected or taken off. A bundled name always finds its item. */
  readonly own: boolean;
}

export interface ItemDetail {
  readonly today: LocalDate;
  readonly item: ItemView;
  readonly otherNames: readonly OtherName[];
  readonly image: string | null;
  readonly times: number;
  /** Null while there is too little history or no steady gap. */
  readonly rhythm: Rhythm | null;
  /** Why it is not suggested although it has a rhythm; null when nothing holds it back. */
  readonly quiet: Quiet | null;
  /** The report of the last three months, for the line that opens it. */
  readonly recent: ItemReport;
  readonly prices: ItemPrices | null;
  /** Newest first. `gapDays` is the time since the purchase before it, null for the first day. */
  readonly purchases: readonly (ShownPurchase & { readonly gapDays: number | null })[];
}

export interface ItemReportView {
  readonly today: LocalDate;
  readonly range: DateRange;
  readonly item: ItemView;
  readonly image: string | null;
  readonly report: ItemReport;
  /** From the last 12 months, whatever the period. */
  readonly prices: ItemPrices | null;
  /** What the user thinks of it, by shop. */
  readonly shopNotes: ReadonlyMap<string, ShopNote>;
  /** From the whole history, not only the period. */
  readonly rhythm: Rhythm | null;
  /** In the period, newest first. */
  readonly purchases: ItemDetail['purchases'];
}

export interface Suggestion {
  readonly item: ItemView;
  readonly rhythm: Rhythm;
  /** What "Add" puts on the list: the amount bought last. */
  readonly amount: ItemAmount | null;
}

export interface SuggestionsView {
  readonly today: LocalDate;
  /** Probably due, most overdue first. */
  readonly due: readonly Suggestion[];
  /** What the user usually buys and has not on the list: quick buttons, with nothing said about timing. */
  readonly usual: readonly ItemView[];
}

export interface BasketView {
  readonly today: LocalDate;
  /** Every row on the list, open ones first. */
  readonly lines: readonly { readonly row: RowView; readonly price: RowPrice | null }[];
  readonly estimate: BasketEstimate;
}

export interface ShoppingService {
  /** Items to buy soon that are not on the list (D-228 to D-231). */
  suggestions(): Promise<SuggestionsView>;
  /** Hides a suggestion for a while; the second time in a row, until it is bought again. */
  notNow(itemId: string): Promise<{ readonly before: SkipState; readonly untilBought: boolean }>;
  undoNotNow(itemId: string, before: SkipState): Promise<void>;
  /** Turns suggestions for an item on or off, and sets the user's own "every … days". */
  setSuggesting(itemId: string, input: unknown): Promise<void>;
  list(): Promise<ListView>;
  /** What the rows on the list may cost, and for how many of them that is known (D-236). */
  basket(): Promise<BasketView>;
  offers(text: string): Promise<ItemOffer[]>;
  add(text: string): Promise<AddResult>;
  /** Adds several items typed in one go. An item already on the list stays as it is. */
  addMany(text: string): Promise<AddManyResult>;
  /** Undo of `addMany`: takes the rows off again, except what was ticked since. */
  removeMany(rowIds: readonly string[]): Promise<void>;
  /** Adds an offered name, with an amount typed after it if there is one. */
  addOffer(offer: Pick<ItemOffer, 'itemId' | 'builtinKey'>, text: string): Promise<AddResult>;
  raise(rowId: string, by: unknown): Promise<void>;
  updateRow(rowId: string, input: unknown): Promise<void>;
  tick(rowId: string): Promise<void>;
  /** Opens a ticked row again and takes back the purchase. Joins the open row when there is one by now. */
  untick(rowId: string): Promise<void>;
  remove(rowId: string): Promise<void>;
  restore(rowId: string): Promise<void>;
  /**
   * Clears the ticked rows. The purchases stay, and take the day and shop of the trip when they are
   * given. Returns what Undo needs.
   */
  finish(trip?: ShoppingTrip): Promise<FinishedTrip>;
  unfinish(finished: FinishedTrip): Promise<void>;
  /** The day of the latest tick, and where groceries were bought lately. */
  finishDefaults(): Promise<{ readonly boughtOn: LocalDate; readonly shops: readonly string[] }>;

  items(period?: ItemReportPeriod): Promise<ItemsView>;
  images(): Promise<ReadonlyMap<string, string>>;
  item(itemId: string): Promise<ItemDetail>;
  report(itemId: string, period: ItemReportPeriod): Promise<ItemReportView>;
  /** The user says that an unusual price is of the same kind, or takes it back (D-302). */
  setPriceChecked(purchaseId: string, checked: boolean): Promise<void>;
  rename(itemId: string, name: string): Promise<void>;
  /** Adds another name the item goes by, or puts it in place of the user's own name `replaces` (D-278). */
  saveName(itemId: string, name: string, replaces: string | null): Promise<void>;
  /** Takes one of the user's own names off the item. What was bought stays. */
  removeName(itemId: string, nameKey: string): Promise<void>;
  setIcon(itemId: string, icon: string | null): Promise<void>;
  setImage(itemId: string, jpegBase64: string): Promise<void>;
  /** Moves names, purchases and rows of `otherId` to `keepId`. */
  merge(keepId: string, otherId: string): Promise<{ readonly undoGroupId: string }>;
  keepApart(a: string, b: string): Promise<void>;
  removeItem(itemId: string): Promise<{ readonly undoGroupId: string }>;
  undo(groupId: string): Promise<void>;
}

export interface ShoppingServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

const MAX_OFFERS = 5;
const MAX_USUAL = 8;
/** Bought on this many days, an item is one of the usual ones. */
const USUAL_TIMES = 2;
const MAX_SHOPS = 6;
const GROCERIES: DefaultCategoryId = 'cat_groceries';
/** Base64 of a 40 KB photo. */
export const MAX_IMAGE_BASE64 = 55_000;

const amountSchema = z.object({ base: z.number().int().min(1).max(MAX_AMOUNT_BASE), unit: z.enum(ITEM_UNITS) });
/** Up to a year, like the column. */
export const MAX_EVERY_DAYS = 365;
const suggestingSchema = z.object({ suggest: z.boolean(), buyEveryDays: z.number().int().min(1).max(MAX_EVERY_DAYS).nullable() });
const tripSchema = z.object({
  boughtOn: z.string().refine(isValidLocalDate, 'Not a calendar date').nullable(),
  merchant: z
    .string()
    .trim()
    .max(ENTRY_TEXT_LIMITS.merchant)
    .transform((text) => (text.length === 0 ? null : text))
    .nullable(),
  prices: z.array(z.object({ rowId: z.string().min(1), paidMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR) })).default([]),
});
const rowInputSchema = z.object({
  amount: amountSchema.nullable(),
  brand: z
    .string()
    .transform(cleanItemName)
    .pipe(z.string().max(60))
    .transform((text) => (text.length === 0 ? null : text))
    .nullable(),
  expectedMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR).nullable(),
});

/** What Undo needs to put back, stored in the action log. */
const undoSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('merge'),
    keepId: z.string(),
    otherId: z.string(),
    nameKeys: z.array(z.string()),
    /** Printed names that moved along; absent in what was logged before migration 014. */
    receiptKeys: z.array(z.string()).default([]),
    purchaseIds: z.array(z.string()),
    rowIds: z.array(z.string()),
    /** The two open rows that became one: the row that went, and the kept row's amount before. */
    joined: z.object({ removedRowId: z.string(), keptRowId: z.string(), keptAmount: amountSchema.nullable() }).nullable(),
    imageMoved: z.boolean(),
    /** Absent in logs from before notes existed. */
    noteShops: z.array(z.string()).default([]),
  }),
  z.object({
    action: z.literal('remove'),
    itemId: z.string(),
    receiptKeys: z.array(z.string()).default([]),
    names: z.array(z.object({ nameKey: z.string(), itemId: z.string(), label: z.string(), source: z.enum(['builtin', 'typed', 'receipt']) })),
    rows: z.array(z.object({ id: z.string(), state: z.enum(['open', 'ticked']) })),
  }),
]);

/** A name the user may change: not the one shown, and not one the bundled list gives the item anyway. */
function isOwnName(item: ItemRecord, name: ItemNameRecord): boolean {
  if (item.name !== null && itemNameKey(item.name) === name.nameKey) return false;
  return item.builtinKey === null || builtinByName(name.nameKey)?.key !== item.builtinKey;
}

/** Newest first, like the purchases it gets. */
function purchasesWithGaps(purchases: readonly ShownPurchase[]): ItemDetail['purchases'] {
  const days = [...new Set(purchases.map((purchase) => purchase.boughtOn))];
  const before = new Map(days.map((day, index) => [day, days[index + 1]]));
  return purchases.map((purchase) => {
    const previous = before.get(purchase.boughtOn);
    return { ...purchase, gapDays: previous === undefined ? null : daysBetween(previous, purchase.boughtOn) };
  });
}

export function createShoppingService(deps: ShoppingServiceDeps): ShoppingService {
  const clock = deps.clock ?? systemClock;
  const today = () => toLocalDate(clock());
  const stamp = () => toUtcTimestamp(clock());
  const { itemOrThrow, takeBuiltin, resolveItem, join, reopen } = createItemBook(deps.newId);

  function write<T>(task: (repo: ShoppingRepository, now: string, tx: SqlExecutor) => Promise<T>): Promise<T> {
    return deps.db.transaction((tx) => task(createShoppingRepository(tx), stamp(), tx));
  }

  async function rowOrThrow(repo: ShoppingRepository, id: string): Promise<ListRow> {
    const row = await repo.findRow(id);
    if (row === null) throw new ShoppingError('NOT_FOUND');
    return row;
  }

  /** A name belongs to one item (D-217), also one the bundled list gives to an item in use. */
  async function nameIsFree(repo: ShoppingRepository, itemId: string, nameKey: string): Promise<void> {
    const taken = await repo.findName(nameKey);
    if (taken !== null && taken.itemId !== itemId) throw new ShoppingError('NAME_TAKEN');
    const builtin = builtinByName(nameKey);
    const item = builtin === null ? null : await repo.findItemByBuiltin(builtin.key);
    if (item !== null && item.id !== itemId) throw new ShoppingError('NAME_TAKEN');
  }

  async function ownNameOrThrow(repo: ShoppingRepository, item: ItemRecord, nameKey: string): Promise<void> {
    const name = await repo.findName(nameKey);
    if (name === null || name.itemId !== item.id) throw new ShoppingError('NOT_FOUND');
    if (!isOwnName(item, name)) throw new ShoppingError('INVALID_INPUT');
  }

  async function putOnList(repo: ShoppingRepository, item: ItemRecord, typed: ItemAmount | null, now: string): Promise<AddResult> {
    const open = await repo.findOpenRow(item.id);
    if (open !== null) {
      const more = typed ?? open.amount;
      return { status: 'on_list', row: { ...open, item }, more: more !== null && (open.amount === null || sameKind(open.amount, more)) ? more : null };
    }
    const rowId = deps.newId();
    await repo.insertRow({ id: rowId, itemId: item.id, amount: typed ?? (await repo.lastAmount(item.id)) }, now);
    return { status: 'added', rowId, item };
  }

  /** "7up" or "Vitamin B 12" is a name when some item goes by it; otherwise a number at the end is an amount. */
  async function readInput(repo: ShoppingRepository, text: string): Promise<ReturnType<typeof parseItemInput>> {
    const whole = itemNameKey(text);
    if (whole !== null && (builtinByName(whole) !== null || (await repo.findName(whole)) !== null)) return { name: text, amount: null };
    return parseItemInput(text);
  }

  async function logUndo(tx: SqlExecutor, itemId: string, actionType: 'update' | 'delete', undo: z.infer<typeof undoSchema>, now: string): Promise<string> {
    const groupId = deps.newId();
    await createActionLogRepository(tx).insert({ id: deps.newId(), entityType: 'item', entityId: itemId, actionType, previous: undo, next: null, groupId }, now);
    return groupId;
  }

  function namesByItem(names: readonly ItemNameRecord[]): Map<string, ItemNameRecord[]> {
    const map = new Map<string, ItemNameRecord[]>();
    for (const name of names) {
      const own = map.get(name.itemId);
      if (own === undefined) map.set(name.itemId, [name]);
      else own.push(name);
    }
    return map;
  }

  async function list(): Promise<ListView> {
    const repo = createShoppingRepository(deps.db);
    const items = new Map((await repo.listItems()).map((item) => [item.id, item]));
    const rows = (await repo.listRows()).flatMap((row) => {
      const item = items.get(row.itemId);
      return item === undefined ? [] : [{ ...row, item }];
    });
    return { open: rows.filter((row) => row.state === 'open'), ticked: rows.filter((row) => row.state === 'ticked') };
  }

  return {
    async suggestions() {
      const repo = createShoppingRepository(deps.db);
      const [items, days, skipped, rows] = [await repo.listItems(), await repo.purchaseDays(), await repo.skipStates(), await repo.listRows()];
      const onList = new Set(rows.map((row) => row.itemId));
      const byItem = new Map<string, BoughtOn[]>();
      for (const day of days) {
        const own = byItem.get(day.itemId);
        if (own === undefined) byItem.set(day.itemId, [day]);
        else own.push(day);
      }
      const leadDays = tripLead(days.map((day) => day.boughtOn));
      const now = today();
      const due: Suggestion[] = [];
      const usual: { readonly item: ItemView; readonly times: number }[] = [];
      for (const item of items) {
        const purchases = byItem.get(item.id) ?? [];
        if (!item.suggest || onList.has(item.id)) continue;
        const rhythm = rhythmOf(purchases, item.buyEveryDays);
        const { hiddenUntil, skips } = skipped.get(item.id) ?? { hiddenUntil: null, skips: 0 };
        const state = rhythm === null ? 'no' : suggestState({ rhythm, today: now, leadDays, hiddenUntil, skips });
        const times = new Set(purchases.map((purchase) => purchase.boughtOn)).size;
        if (rhythm !== null && state === 'due') due.push({ item, rhythm, amount: purchases.findLast((purchase) => purchase.amount !== null)?.amount ?? null });
        // "Not now" also means not as a button.
        else if (state === 'often' || (times >= USUAL_TIMES && skips === 0)) usual.push({ item, times });
      }
      return {
        today: now,
        due: due.sort((a, b) => overdueDays(b.rhythm, now) - overdueDays(a.rhythm, now)),
        usual: usual
          .sort((a, b) => b.times - a.times)
          .slice(0, MAX_USUAL)
          .map((entry) => entry.item),
      };
    },

    notNow(itemId) {
      return write(async (repo, now) => {
        const item = await itemOrThrow(repo, itemId);
        const rhythm = rhythmOf(await repo.purchases(itemId), item.buyEveryDays);
        if (rhythm === null || isOften(rhythm)) throw new ShoppingError('NOT_FOUND');
        const before = (await repo.skipStates()).get(itemId) ?? { hiddenUntil: null, skips: 0 };
        const skips = before.skips + 1;
        await repo.setSkipState(itemId, { hiddenUntil: hideUntil(rhythm, today()), skips }, now);
        return { before, untilBought: skips >= MAX_SKIPS };
      });
    },

    undoNotNow: (itemId, before) => write((repo, now) => repo.setSkipState(itemId, before, now)),

    setSuggesting(itemId, input) {
      return write(async (repo, now) => {
        const parsed = suggestingSchema.safeParse(input);
        if (!parsed.success) throw new ShoppingError('INVALID_INPUT');
        await itemOrThrow(repo, itemId);
        await repo.setSuggesting(itemId, parsed.data.suggest, parsed.data.buyEveryDays, now);
      });
    },

    list,

    async basket() {
      const repo = createShoppingRepository(deps.db);
      const { open, ticked } = await list();
      const now = today();
      const past = groupBy([...(await repo.purchasesBetween({ from: addDays(now, -PRICE_MAX_AGE_DAYS), to: now }))].reverse(), (purchase) => purchase.itemId);
      const lines = [...open, ...ticked].map((row) => ({ row, price: rowPrice(row, past.get(row.itemId) ?? []) }));
      return { today: now, lines, estimate: basketEstimate(lines.map((line) => line.price)) };
    },

    async offers(text) {
      const typed = itemNameKey(parseItemInput(text).name);
      if (typed === null || Array.from(typed).length < 2) return [];
      const repo = createShoppingRepository(deps.db);
      const items = new Map((await repo.listItems()).map((item) => [item.id, item]));
      const names = await repo.listNames();
      const times = new Map((await repo.uses()).map((use) => [use.itemId, use.times]));
      const taken = new Set(names.map((name) => name.nameKey));
      const candidates: { offer: ItemOffer; names: string[] }[] = [];
      for (const [itemId, own] of namesByItem(names)) {
        const item = items.get(itemId);
        if (item !== undefined) candidates.push({ offer: { key: item.id, itemId: item.id, builtinKey: item.builtinKey, name: item.name, icon: item.icon, itemKind: item.itemKind }, names: own.map((name) => name.nameKey) });
      }
      for (const builtin of builtinItems()) {
        const keys = builtinLabels(builtin).flatMap((label) => itemNameKey(label) ?? []);
        if (!keys.some((key) => taken.has(key))) candidates.push({ offer: { key: builtin.key, itemId: null, builtinKey: builtin.key, name: null, icon: null, itemKind: builtin.kind }, names: keys });
      }
      return candidates
        .flatMap(({ offer, names: own }) => {
          const rank = matchRank(own, typed);
          return rank === null ? [] : [{ offer, rank, times: times.get(offer.itemId ?? '') ?? 0 }];
        })
        // Among equal matches, what is bought most.
        .sort((a, b) => a.rank - b.rank || b.times - a.times)
        .slice(0, MAX_OFFERS)
        .map((candidate) => candidate.offer);
    },

    add(text) {
      return write(async (repo, now) => {
        const input = await readInput(repo, text);
        const item = await resolveItem(repo, input.name, now);
        return putOnList(repo, item, resolveAmount(input.amount, item.usualUnit), now);
      });
    },

    addMany(text) {
      return write(async (repo, now) => {
        const parts = splitItems(text);
        if (parts.length === 0 || parts.length > MAX_ITEMS_AT_ONCE) throw new ShoppingError('INVALID_INPUT');
        const addedRowIds: string[] = [];
        const alreadyOnList: ItemView[] = [];
        for (const part of parts) {
          const input = await readInput(repo, part);
          const item = await resolveItem(repo, input.name, now);
          const result = await putOnList(repo, item, resolveAmount(input.amount, item.usualUnit), now);
          if (result.status === 'added') addedRowIds.push(result.rowId);
          else if (!alreadyOnList.some((known) => known.id === item.id)) alreadyOnList.push(item);
        }
        return { addedRowIds, alreadyOnList };
      });
    },

    removeMany(rowIds) {
      return write(async (repo, now) => {
        for (const id of rowIds) {
          const row = await repo.findRow(id);
          if (row?.state === 'open') await repo.setRowState(id, 'removed', now);
        }
      });
    },

    addOffer(offer, text) {
      return write(async (repo, now) => {
        const builtin = offer.builtinKey === null ? null : builtinItem(offer.builtinKey);
        const item = offer.itemId !== null ? await itemOrThrow(repo, offer.itemId) : builtin !== null ? await takeBuiltin(repo, builtin, now) : null;
        if (item === null) throw new ShoppingError('NOT_FOUND');
        const input = await readInput(repo, text);
        return putOnList(repo, item, resolveAmount(input.amount, item.usualUnit), now);
      });
    },

    raise(rowId, by) {
      return write(async (repo, now) => {
        const more = amountSchema.safeParse(by);
        const row = await rowOrThrow(repo, rowId);
        if (!more.success || row.state !== 'open') throw new ShoppingError('INVALID_INPUT');
        const amount = row.amount === null ? more.data : addAmounts(row.amount, more.data);
        if (amount === null) throw new ShoppingError('INVALID_INPUT');
        await repo.updateRow(rowId, { ...row, amount }, now);
      });
    },

    updateRow(rowId, input) {
      return write(async (repo, now) => {
        const values = rowInputSchema.safeParse(input);
        if (!values.success) throw new ShoppingError('INVALID_INPUT');
        const row = await rowOrThrow(repo, rowId);
        await repo.updateRow(rowId, values.data, now);
        if (row.state === 'ticked') await repo.setTickAmount(rowId, values.data.amount, now);
      });
    },

    tick(rowId) {
      return write(async (repo, now) => {
        const row = await rowOrThrow(repo, rowId);
        if (row.state === 'ticked') return;
        if (row.state !== 'open') throw new ShoppingError('NOT_FOUND');
        await repo.setRowState(rowId, 'ticked', now);
        // A receipt scanned before the tick already holds this purchase (D-225).
        const bought = await repo.receiptPurchaseNear(row.itemId, today());
        const addedAt = await repo.rowCreatedAt(rowId);
        if (bought !== null && addedAt !== null && toLocalDate(new Date(addedAt)) <= bought.boughtOn) return repo.setPurchaseRow(bought.id, rowId, 'tick', now);
        await repo.insertPurchase({ id: deps.newId(), itemId: row.itemId, boughtOn: today(), amount: row.amount, source: 'tick', shoppingItemId: rowId }, now);
      });
    },

    untick(rowId) {
      return write(async (repo, now) => {
        const row = await rowOrThrow(repo, rowId);
        if (row.state !== 'ticked') return;
        await repo.deleteTick(rowId);
        await reopen(repo, row, now);
      });
    },

    remove(rowId) {
      return write(async (repo, now) => {
        const row = await rowOrThrow(repo, rowId);
        if (row.state === 'open') await repo.setRowState(rowId, 'removed', now);
      });
    },

    restore(rowId) {
      return write(async (repo, now) => {
        const row = await rowOrThrow(repo, rowId);
        if (row.state === 'removed') await reopen(repo, row, now);
      });
    },

    finish(trip) {
      return write(async (repo, now) => {
        const rowIds = (await repo.listRows()).filter((row) => row.state === 'ticked').map((row) => row.id);
        const before = trip === undefined ? [] : await repo.tickFacts(rowIds);
        if (trip !== undefined) {
          const { boughtOn, merchant, prices } = tripSchema.parse(trip);
          const paid = new Map(prices.map((price) => [price.rowId, price.paidMinor]));
          for (const facts of before) {
            await repo.setTickFacts({ rowId: facts.rowId, boughtOn: boughtOn ?? facts.boughtOn, merchant, paidMinor: paid.get(facts.rowId) ?? facts.paidMinor }, now);
          }
        }
        for (const id of rowIds) await repo.setRowState(id, 'cleared', now);
        return { rowIds, before };
      });
    },

    unfinish({ rowIds, before }) {
      return write(async (repo, now) => {
        for (const facts of before) await repo.setTickFacts(facts, now);
        for (const id of rowIds) {
          const row = await repo.findRow(id);
          if (row?.state === 'cleared') await repo.setRowState(id, 'ticked', now);
        }
      });
    },

    async finishDefaults() {
      const repo = createShoppingRepository(deps.db);
      const ticked = (await repo.listRows()).filter((row) => row.state === 'ticked').map((row) => row.id);
      const days = (await repo.tickFacts(ticked)).map((facts) => facts.boughtOn).sort();
      return { boughtOn: days.at(-1) ?? today(), shops: await repo.recentShops(GROCERIES, MAX_SHOPS) };
    },

    async items(period = 'months3') {
      const repo = createShoppingRepository(deps.db);
      const range = itemReportRange(period, today());
      const bought = groupBy(await repo.purchasesBetween(range), (purchase) => purchase.itemId);
      const [items, names, uses, kept] = [await repo.listItems(), namesByItem(await repo.listNames()), await repo.uses(), await repo.keptApart()];
      const useOf = new Map<string, ItemUse>(uses.map((use) => [use.itemId, use]));
      const pair = findSamePair(
        items.map((item) => {
          const own = names.get(item.id) ?? [];
          const builtin = item.builtinKey === null ? null : builtinItem(item.builtinKey);
          const main = item.name !== null ? [item.name] : builtin !== null ? [builtin.en, builtin.bn] : [];
          return {
            id: item.id,
            builtinKey: item.builtinKey,
            mainNames: main.flatMap((name) => itemNameKey(name) ?? []),
            names: own.map((name) => name.nameKey),
            timesBought: useOf.get(item.id)?.times ?? 0,
          };
        }),
        new Set(kept.map((entry) => pairKey(entry.a, entry.b))),
      );
      const keep = items.find((item) => item.id === pair?.keep);
      const other = items.find((item) => item.id === pair?.other);
      return {
        today: today(),
        items: items
          .map((item) => {
            const own = bought.get(item.id) ?? [];
            const priced = own.some((purchase) => purchase.paidMinor !== null);
            const { times, pricedTimes, spentMinor } = itemReport(own);
            return { item, times, pricedTimes, spentMinor: priced ? spentMinor : null, lastOn: useOf.get(item.id)?.lastOn ?? null };
          })
          .sort((a, b) => (b.spentMinor ?? 0) - (a.spentMinor ?? 0) || b.times - a.times || (b.lastOn ?? '').localeCompare(a.lastOn ?? '')),
        groceries: explainedSpending(await repo.categoryEntries(GROCERIES, range), await repo.pricedByReceipt(GROCERIES)),
        question: keep !== undefined && other !== undefined ? { keep, other } : null,
      };
    },

    images() {
      return createShoppingRepository(deps.db).images();
    },

    async item(itemId) {
      const repo = createShoppingRepository(deps.db);
      const item = await itemOrThrow(repo, itemId);
      const [names, purchases, image] = [await repo.listNames(itemId), await repo.purchases(itemId), await repo.image(itemId)];
      const recent = itemReportRange('months3', today());
      const book = await createShopRepository(deps.db).book();
      const rhythm = rhythmOf(purchases, item.buyEveryDays);
      const skipped = (await repo.skipStates()).get(itemId) ?? { hiddenUntil: null, skips: 0 };
      return {
        today: today(),
        item,
        otherNames: names.map((name) => ({ key: name.nameKey, label: name.label, own: isOwnName(item, name) })),
        image,
        times: new Set(purchases.map((purchase) => purchase.boughtOn)).size,
        rhythm,
        quiet: rhythm === null ? null : quietReason({ rhythm, today: today(), ...skipped }),
        recent: itemReport(purchases.filter((purchase) => contains(recent, purchase.boughtOn))),
        prices: pricesWith(book, itemId, purchases, today()),
        purchases: purchasesWithGaps(purchases),
      };
    },

    async report(itemId, period) {
      const repo = createShoppingRepository(deps.db);
      const item = await itemOrThrow(repo, itemId);
      const [purchases, image] = [await repo.purchases(itemId), await repo.image(itemId)];
      const range = itemReportRange(period, today());
      const book = await createShopRepository(deps.db).book();
      const shown = purchasesWithGaps(purchases).filter((purchase) => contains(range, purchase.boughtOn));
      return { today: today(), range, item, image, report: itemReport(shown), prices: pricesWith(book, itemId, purchases, today()), shopNotes: book.notesOf(itemId), rhythm: rhythmOf(purchases, item.buyEveryDays), purchases: shown };
    },

    setPriceChecked(purchaseId, checked) {
      return write(async (repo, now) => {
        if (!(await repo.setPriceChecked(purchaseId, checked, now))) throw new ShoppingError('NOT_FOUND');
      });
    },

    rename(itemId, name) {
      return write(async (repo, now) => {
        const label = nameSchema.safeParse(name);
        const nameKey = label.success ? itemNameKey(label.data) : null;
        if (!label.success || nameKey === null) throw new ShoppingError('INVALID_INPUT');
        await itemOrThrow(repo, itemId);
        await nameIsFree(repo, itemId, nameKey);
        // The old names stay, so typing one still finds this item.
        await repo.addName({ nameKey, itemId, label: label.data, source: 'typed' }, now);
        await repo.setItemName(itemId, label.data, now);
      });
    },

    saveName(itemId, name, replaces) {
      return write(async (repo, now) => {
        const label = nameSchema.safeParse(name);
        const nameKey = label.success ? itemNameKey(label.data) : null;
        if (!label.success || nameKey === null) throw new ShoppingError('INVALID_INPUT');
        const item = await itemOrThrow(repo, itemId);
        await nameIsFree(repo, itemId, nameKey);
        if (replaces !== null) {
          await ownNameOrThrow(repo, item, replaces);
          await repo.deleteName(replaces);
        }
        await repo.addName({ nameKey, itemId, label: label.data, source: 'typed' }, now);
      });
    },

    removeName(itemId, nameKey) {
      return write(async (repo) => {
        await ownNameOrThrow(repo, await itemOrThrow(repo, itemId), nameKey);
        await repo.deleteName(nameKey);
      });
    },

    setIcon(itemId, icon) {
      return write(async (repo, now) => {
        if (icon !== null && !isItemPicture(icon) && !isItemIcon(icon)) throw new ShoppingError('INVALID_INPUT');
        await itemOrThrow(repo, itemId);
        await repo.setItemIcon(itemId, icon, now);
        await repo.deleteImage(itemId);
      });
    },

    setImage(itemId, jpegBase64) {
      return write(async (repo, now) => {
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(jpegBase64) || jpegBase64.length > MAX_IMAGE_BASE64) throw new ShoppingError('INVALID_INPUT');
        await itemOrThrow(repo, itemId);
        await repo.saveImage(itemId, jpegBase64, now);
      });
    },

    merge(keepId, otherId) {
      return write(async (repo, now, tx) => {
        if (keepId === otherId) throw new ShoppingError('INVALID_INPUT');
        await itemOrThrow(repo, keepId);
        await itemOrThrow(repo, otherId);
        const names = await repo.listNames(otherId);
        const purchaseIds = await repo.allPurchaseIds(otherId);
        const receiptKeys = [...(await repo.receiptNames())].flatMap(([key, itemId]) => (itemId === otherId ? [key] : []));

        const [keptOpen, otherOpen] = [await repo.findOpenRow(keepId), await repo.findOpenRow(otherId)];
        let joined: { removedRowId: string; keptRowId: string; keptAmount: ItemAmount | null } | null = null;
        if (keptOpen !== null && otherOpen !== null) {
          joined = { removedRowId: otherOpen.id, keptRowId: keptOpen.id, keptAmount: keptOpen.amount };
          await join(repo, keptOpen, otherOpen, now);
        }
        const rowIds = await repo.allRowIds(otherId);
        for (const id of rowIds) await repo.moveRow(id, keepId, now);
        for (const name of names) await repo.moveName(name.nameKey, keepId);
        for (const id of purchaseIds) await repo.movePurchase(id, keepId, now);
        for (const key of receiptKeys) await repo.setReceiptName(key, keepId, now);
        const noteShops = await createShopRepository(tx).moveItemNotes(otherId, keepId, now);
        const image = await repo.image(otherId);
        const imageMoved = image !== null && (await repo.image(keepId)) === null;
        if (image !== null && imageMoved) await repo.saveImage(keepId, image, now);
        await repo.setItemDeleted(otherId, now, now);
        const undoGroupId = await logUndo(
          tx,
          keepId,
          'update',
          { action: 'merge', keepId, otherId, nameKeys: names.map((name) => name.nameKey), receiptKeys, purchaseIds, rowIds, joined, imageMoved, noteShops },
          now,
        );
        return { undoGroupId };
      });
    },

    keepApart(a, b) {
      return write(async (repo, now) => {
        if (a === b) throw new ShoppingError('INVALID_INPUT');
        await itemOrThrow(repo, a);
        await itemOrThrow(repo, b);
        await repo.keepApart(a, b, now);
      });
    },

    removeItem(itemId) {
      return write(async (repo, now, tx) => {
        await itemOrThrow(repo, itemId);
        const names = await repo.listNames(itemId);
        const rows = (await repo.rowsOf(itemId)).flatMap((row) => (row.state === 'open' || row.state === 'ticked' ? [{ id: row.id, state: row.state }] : []));
        for (const row of rows) await repo.setRowState(row.id, 'removed', now);
        await repo.deleteNames(itemId);
        const receiptKeys = [...(await repo.receiptNames())].flatMap(([key, owner]) => (owner === itemId ? [key] : []));
        for (const key of receiptKeys) await repo.deleteReceiptName(key);
        await repo.setItemDeleted(itemId, now, now);
        return { undoGroupId: await logUndo(tx, itemId, 'delete', { action: 'remove', itemId, receiptKeys, names, rows }, now) };
      });
    },

    undo(groupId) {
      return write(async (repo, now, tx) => {
        const logs = createActionLogRepository(tx);
        if (!(await logs.isGroupUndoable(groupId))) throw new ShoppingError('CANNOT_UNDO');
        const undo = undoSchema.safeParse((await logs.listGroup(groupId))[0]?.previous);
        if (!undo.success) throw new ShoppingError('CANNOT_UNDO');
        const saved = undo.data;
        if (saved.action === 'merge') {
          await repo.setItemDeleted(saved.otherId, null, now);
          for (const key of saved.nameKeys) await repo.moveName(key, saved.otherId);
          for (const id of saved.purchaseIds) await repo.movePurchase(id, saved.otherId, now);
          for (const key of saved.receiptKeys) await repo.setReceiptName(key, saved.otherId, now);
          for (const id of saved.rowIds) await repo.moveRow(id, saved.otherId, now);
          if (saved.joined !== null) {
            const kept = await rowOrThrow(repo, saved.joined.keptRowId);
            await repo.updateRow(kept.id, { ...kept, amount: saved.joined.keptAmount }, now);
            await repo.setRowState(saved.joined.removedRowId, 'open', now);
          }
          await createShopRepository(tx).moveItemNotes(saved.keepId, saved.otherId, now, saved.noteShops);
          if (saved.imageMoved) await repo.deleteImage(saved.keepId);
        } else {
          // A name or the bundled item may have been used again in between; then the old one stays removed.
          for (const name of saved.names) if ((await repo.findName(name.nameKey)) !== null) throw new ShoppingError('CANNOT_UNDO');
          await repo.setItemDeleted(saved.itemId, null, now);
          for (const name of saved.names) await repo.addName(name, now);
          for (const key of saved.receiptKeys) await repo.setReceiptName(key, saved.itemId, now);
          for (const row of saved.rows) await repo.setRowState(row.id, row.state, now);
        }
        await logs.markGroupUndone(groupId, now);
      });
    },
  };
}
