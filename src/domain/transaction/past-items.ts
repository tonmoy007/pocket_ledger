import type { ItemKind } from '@/domain/lines/item-kinds';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { itemNameKey } from '@/domain/shopping/item-name';
import { closeSpelling } from '@/domain/shopping/similar';

/**
 * Items bought before, offered while typing the items of an entry (D-273). Pure. An offer only fills
 * the fields; the user sees every figure and saves it.
 */
interface LastTime {
  readonly quantity: number | null;
  readonly totalMinor: number;
}

export interface PastItem extends LastTime {
  readonly key: string;
  /** As written the last time. */
  readonly name: string;
  /** The category it had the last time it had one. */
  readonly categoryId: string | null;
  readonly itemKind: ItemKind | null;
  /** On how many days it was bought. */
  readonly times: number;
  readonly lastOn: string;
  /** What it cost the last time at each shop, by merchant key. */
  readonly byShop: ReadonlyMap<string, LastTime>;
}

export interface PastLine extends LastTime {
  readonly name: string;
  readonly categoryId: string | null;
  readonly itemKind: ItemKind | null;
  readonly boughtOn: string;
  readonly merchant: string | null;
}

/** One item per name. `lines` come newest first. */
export function groupPastItems(lines: readonly PastLine[]): PastItem[] {
  const groups = new Map<string, { first: PastLine; categoryId: string | null; itemKind: ItemKind | null; days: Set<string>; byShop: Map<string, LastTime> }>();
  for (const line of lines) {
    const key = itemNameKey(line.name);
    if (key === null) continue;
    let group = groups.get(key);
    if (group === undefined) {
      group = { first: line, categoryId: null, itemKind: null, days: new Set(), byShop: new Map() };
      groups.set(key, group);
    }
    if (group.categoryId === null) {
      group.categoryId = line.categoryId;
      group.itemKind = line.itemKind;
    }
    group.days.add(line.boughtOn);
    const shop = toMerchantKey(line.merchant);
    if (shop !== null && !group.byShop.has(shop)) group.byShop.set(shop, { quantity: line.quantity, totalMinor: line.totalMinor });
  }
  return [...groups].map(([key, { first, categoryId, itemKind, days, byShop }]) => ({
    key,
    name: first.name,
    quantity: first.quantity,
    totalMinor: first.totalMinor,
    categoryId,
    itemKind,
    times: days.size,
    lastOn: first.boughtOn,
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
  readonly limit: number;
}

/** 0 the name itself, 1 it starts so, 2 a later word does, 3 likely a misspelling, null no match. */
function matchRank(key: string, typed: string): number | null {
  if (key === typed) return 0;
  if (key.startsWith(typed)) return 1;
  if (key.includes(` ${typed}`)) return 2;
  return closeSpelling(key, typed) ? 3 : null;
}

/** With nothing typed: what is bought at this shop, then what is bought most. Otherwise the best matches. */
export function offerPastItems(past: readonly PastItem[], { text, merchant, taken, limit }: OfferQuery): ItemOffer[] {
  const typed = itemNameKey(text);
  const shop = toMerchantKey(merchant);
  const used = new Set(taken.map(itemNameKey));
  return past
    .flatMap((item) => {
      const rank = typed === null ? 0 : matchRank(item.key, typed);
      if (rank === null || used.has(item.key)) return [];
      const here = shop === null ? undefined : item.byShop.get(shop);
      return [{ item, rank, here }];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.here !== undefined) - Number(a.here !== undefined) ||
        b.item.times - a.item.times ||
        (a.item.lastOn < b.item.lastOn ? 1 : a.item.lastOn > b.item.lastOn ? -1 : 0) ||
        (a.item.key < b.item.key ? -1 : 1),
    )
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
