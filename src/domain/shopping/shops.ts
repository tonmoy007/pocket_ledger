import type { LocalDate } from '@/domain/date/local-date';

import type { ItemPrices } from './item-prices';

/**
 * Shops as the user knows them, and what they think of an item there (D-305 to D-307). A shop can go
 * by several printed names; joining them changes how prices and notes are grouped, never an entry.
 */
export const RATINGS = ['good', 'ok', 'avoid'] as const;
export type Rating = (typeof RATINGS)[number];
export const SHOP_NOTE_MAX = 140;

export interface ShopJoin {
  readonly merchantKey: string;
  readonly shopKey: string;
  readonly shopName: string;
}

export interface ShopNote {
  readonly rating: Rating | null;
  readonly note: string | null;
}

export interface ItemShopNote extends ShopNote {
  readonly itemId: string;
  readonly shopKey: string;
}

export interface ShopBook {
  keyOf(merchantKey: string): string;
  /** The same purchase under the shop its name was joined to. */
  resolve<T extends { readonly merchant: string | null; readonly merchantKey: string | null }>(purchase: T): T;
  /** The notes about an item, by shop. */
  notesOf(itemId: string): ReadonlyMap<string, ShopNote>;
  avoidOf(itemId: string): ReadonlySet<string>;
  noteOf(shopKey: string): string | null;
}

/**
 * Notes stay under the name they were written for, so taking a join back brings them back as well.
 * While joined, the one under the shop's own name wins. `itemNotes` and `shopNotes` newest first.
 */
export function shopBook(joins: readonly ShopJoin[], itemNotes: readonly ItemShopNote[], shopNotes: readonly { readonly shopKey: string; readonly note: string }[]): ShopBook {
  const joined = new Map(joins.map((join) => [join.merchantKey, join]));
  const keyOf = (merchantKey: string) => joined.get(merchantKey)?.shopKey ?? merchantKey;
  const byItem = new Map<string, Map<string, ShopNote>>();
  const ownFirst = <T extends { readonly shopKey: string }>(notes: readonly T[]) => [...notes].sort((a, b) => Number(joined.has(a.shopKey)) - Number(joined.has(b.shopKey)));
  for (const { itemId, shopKey, rating, note } of ownFirst(itemNotes)) {
    const own = byItem.get(itemId) ?? new Map<string, ShopNote>();
    byItem.set(itemId, own);
    if (!own.has(keyOf(shopKey))) own.set(keyOf(shopKey), { rating, note });
  }
  const notesOf = (itemId: string): ReadonlyMap<string, ShopNote> => byItem.get(itemId) ?? new Map<string, ShopNote>();
  return {
    keyOf,
    resolve: (purchase) => {
      const join = purchase.merchantKey === null ? undefined : joined.get(purchase.merchantKey);
      return join === undefined ? purchase : { ...purchase, merchant: join.shopName, merchantKey: join.shopKey };
    },
    notesOf,
    avoidOf: (itemId) => new Set([...notesOf(itemId)].flatMap(([key, note]) => (note.rating === 'avoid' ? [key] : []))),
    noteOf: (shopKey) => ownFirst(shopNotes).find((entry) => keyOf(entry.shopKey) === shopKey)?.note ?? null,
  };
}

/** What a shop's price of an item says beside the other shops. */
export type PriceHint =
  | { readonly kind: 'cheapest' }
  | { readonly kind: 'elsewhere'; readonly merchant: string; readonly lessMinor: number }
  /** Nothing to compare with: only what it cost here last. */
  | { readonly kind: 'last'; readonly priceMinor: number; readonly date: LocalDate };

/** Null when the item has no price at this shop. */
export function priceHint(prices: ItemPrices | null, shopKey: string): PriceHint | null {
  const here = prices?.shops.find((shop) => shop.merchantKey === shopKey);
  if (prices === null || here === undefined) return null;
  const { cheapest } = prices;
  if (here.recent && cheapest?.kind === 'cheapest') {
    if (cheapest.merchantKey === shopKey) return { kind: 'cheapest' };
    // An avoided shop can have the lower price; it is still not the one to go to.
    if (cheapest.priceMinor < here.priceMinor) return { kind: 'elsewhere', merchant: cheapest.merchant, lessMinor: here.priceMinor - cheapest.priceMinor };
  }
  return { kind: 'last', priceMinor: here.priceMinor, date: here.date };
}
