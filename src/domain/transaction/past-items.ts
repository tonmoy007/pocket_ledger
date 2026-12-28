import { daysBetween, type LocalDate } from '@/domain/date/local-date';
import type { ItemKind } from '@/domain/lines/item-kinds';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { itemNameKey } from '@/domain/shopping/item-name';
import { matchRank } from '@/domain/suggest/name-match';
import { recencyWeight } from '@/domain/suggest/recency';

/**
 * Items bought before, offered while typing the items of an entry (D-273, D-276). Pure. An offer
 * only fills the fields; the user sees every figure and saves it.
 */
interface LastTime {
  readonly quantity: number | null;
  readonly totalMinor: number;
}

export interface PastItem extends LastTime {
  readonly key: string;
  /** As written the last time. */
  readonly name: string;
  /** Every name it answers to: as written, and the other names of its item. */
  readonly names: ReadonlySet<string>;
  /** The category it had the last time it had one. */
  readonly categoryId: string | null;
  readonly itemKind: ItemKind | null;
  /** The days it was bought on, newest first. */
  readonly days: readonly LocalDate[];
  /** The receipts and typed lists it was on. */
  readonly baskets: ReadonlySet<string>;
  /** What it cost the last time at each shop, by merchant key. */
  readonly byShop: ReadonlyMap<string, LastTime>;
}

export interface PastLine extends LastTime {
  readonly name: string;
  readonly categoryId: string | null;
  readonly itemKind: ItemKind | null;
  readonly boughtOn: string;
  readonly merchant: string | null;
  /** The receipt or typed list it is on. */
  readonly basketId: string;
  /** The item it was matched to, if any. */
  readonly itemId: string | null;
}

/** Names of the user's items: the name key and the item it belongs to. */
export type ItemNameOwners = ReadonlyMap<string, string>;

interface Group {
  readonly first: PastLine;
  readonly key: string;
  readonly names: Set<string>;
  readonly itemIds: Set<string>;
  categoryId: string | null;
  itemKind: ItemKind | null;
  readonly days: Set<string>;
  readonly baskets: Set<string>;
  readonly byShop: Map<string, LastTime>;
}

/**
 * One offer per thing. Names the user knows as one item ("Egg", "ডিম") are one offer; a printed name
 * stays its own, because it may say a size and has its own price, but is found by the item's names.
 * `lines` come newest first.
 */
export function groupPastItems(lines: readonly PastLine[], owners: ItemNameOwners = new Map()): PastItem[] {
  const groups = new Map<string, Group>();
  for (const line of lines) {
    const key = itemNameKey(line.name);
    if (key === null) continue;
    const owner = owners.get(key);
    const id = owner === undefined ? `name:${key}` : `item:${owner}`;
    let group = groups.get(id);
    if (group === undefined) {
      group = { first: line, key, names: new Set(), itemIds: new Set(), categoryId: null, itemKind: null, days: new Set(), baskets: new Set(), byShop: new Map() };
      groups.set(id, group);
    }
    if (group.categoryId === null) {
      group.categoryId = line.categoryId;
      group.itemKind = line.itemKind;
    }
    group.names.add(key);
    const itemId = owner ?? line.itemId;
    if (itemId !== null) group.itemIds.add(itemId);
    group.days.add(line.boughtOn);
    group.baskets.add(line.basketId);
    const shop = toMerchantKey(line.merchant);
    if (shop !== null && !group.byShop.has(shop)) group.byShop.set(shop, { quantity: line.quantity, totalMinor: line.totalMinor });
  }

  const namesOf = new Map<string, string[]>();
  for (const [name, itemId] of owners) {
    const own = namesOf.get(itemId);
    if (own === undefined) namesOf.set(itemId, [name]);
    else own.push(name);
  }
  return [...groups.values()].map(({ first, key, names, itemIds, categoryId, itemKind, days, baskets, byShop }) => ({
    key,
    name: first.name,
    names: new Set([...names, ...[...itemIds].flatMap((itemId) => namesOf.get(itemId) ?? [])]),
    quantity: first.quantity,
    totalMinor: first.totalMinor,
    categoryId,
    itemKind,
    days: [...days],
    baskets,
    byShop,
  }));
}

export interface ItemOffer extends LastTime {
  readonly key: string;
  readonly name: string;
  readonly categoryId: string | null;
  readonly itemKind: ItemKind | null;
  /** The figures are from this shop. */
  readonly atShop: boolean;
}

export interface OfferQuery {
  readonly text: string;
  readonly merchant: string;
  /** Names already on the entry. */
  readonly taken: readonly string[];
  readonly today: LocalDate;
  readonly limit: number;
}

/** How much more an item counts when it is always bought with what is on the entry. */
const TOGETHER_BOOST = 3;
/** From this many days bought, the usual gap says whether it is too soon to buy again. */
const GAP_DAYS_NEEDED = 3;
/** Bought again within half its usual gap is unlikely: it counts this much. */
const TOO_SOON = 0.3;

/** Bought so recently, for how often it is bought, that it is probably not on this trip. */
function isTooSoon(days: readonly LocalDate[], today: LocalDate): boolean {
  const last = days[0];
  if (days.length < GAP_DAYS_NEEDED || last === undefined) return false;
  const gaps = days
    .slice(0, -1)
    .map((day, index) => daysBetween(days[index + 1] ?? day, day))
    .sort((a, b) => a - b);
  const usual = gaps[Math.floor(gaps.length / 2)] ?? 0;
  // The same day can be the same shopping, logged in two entries.
  const since = daysBetween(last, today);
  return since > 0 && since * 2 < usual;
}

/** 0 to 1: of the times what is on the entry was bought, how often this was too. */
function togetherWith(item: PastItem, onEntry: readonly PastItem[]): number {
  let shared = 0;
  let all = 0;
  for (const other of onEntry) {
    for (const basket of other.baskets) {
      all += 1;
      if (item.baskets.has(basket)) shared += 1;
    }
  }
  return all === 0 ? 0 : shared / all;
}

/**
 * With nothing typed: what is likely next. What this shop sold comes first; within that, what is
 * bought often and lately, more so with what is already on the entry, less so when it was just
 * bought. With a text, the best matches first and the same order among equals.
 */
export function offerPastItems(past: readonly PastItem[], { text, merchant, taken, today, limit }: OfferQuery): ItemOffer[] {
  const typed = itemNameKey(text);
  const shop = toMerchantKey(merchant);
  const used = new Set(taken.flatMap((name) => itemNameKey(name) ?? []));
  const onEntry: PastItem[] = [];
  const free: PastItem[] = [];
  for (const item of past) (used.has(item.key) || [...used].some((name) => item.names.has(name)) ? onEntry : free).push(item);
  return free
    .flatMap((item) => {
      const rank = typed === null ? 0 : matchRank(item.names, typed);
      if (rank === null) return [];
      const often = item.days.reduce((sum, day) => sum + recencyWeight(day, today), 0);
      const score = often * (isTooSoon(item.days, today) ? TOO_SOON : 1) * (1 + TOGETHER_BOOST * togetherWith(item, onEntry));
      return [{ item, rank, score, here: shop === null ? undefined : item.byShop.get(shop) }];
    })
    .sort((a, b) => a.rank - b.rank || Number(b.here !== undefined) - Number(a.here !== undefined) || b.score - a.score || (a.item.key < b.item.key ? -1 : 1))
    .slice(0, limit)
    .map(({ item, here }) => ({
      key: item.key,
      name: item.name,
      categoryId: item.categoryId,
      itemKind: item.itemKind,
      quantity: (here ?? item).quantity,
      totalMinor: (here ?? item).totalMinor,
      atShop: here !== undefined,
    }));
}
