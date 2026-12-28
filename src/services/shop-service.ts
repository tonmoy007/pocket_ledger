import { z } from 'zod';

import { createShopRepository, type ShopRepository } from '@/db/repositories/shop-repository';
import { createShoppingRepository, type ShownPurchase } from '@/db/repositories/shopping-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { groupBy } from '@/domain/shopping/item-report';
import { itemPrices, type ItemPrices } from '@/domain/shopping/item-prices';
import { priceHint, RATINGS, SHOP_NOTE_MAX, type PriceHint, type ShopBook, type ShopJoin, type ShopNote } from '@/domain/shopping/shops';
import { ShoppingError } from '@/services/shopping-items';
import type { ItemView } from '@/services/shopping-service';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/**
 * Shops, what the user noted about them and about items there, and the reminders on the shopping list
 * (D-307 to D-310). Reads prices from purchases; never writes an entry, a receipt or a purchase.
 */
export interface Shop {
  readonly key: string;
  readonly name: string;
  readonly lastOn: LocalDate;
}

export interface ShopHint {
  readonly note: ShopNote | null;
  readonly price: PriceHint | null;
  readonly unit: ItemPrices['unit'] | null;
}

export interface ShopItem {
  readonly item: ItemView;
  readonly unit: ItemPrices['unit'] | null;
  /** The latest price here; null when none is known. */
  readonly priceMinor: number | null;
  /** Null for a note about an item not bought here. */
  readonly date: LocalDate | null;
  readonly note: ShopNote | null;
  readonly hint: PriceHint | null;
}

export interface ShopView {
  readonly today: LocalDate;
  readonly shop: Shop;
  readonly note: string | null;
  /** The other names joined to it. */
  readonly joined: readonly { readonly key: string; readonly name: string }[];
  /** Items also bought at another shop lately, so their prices could be compared. */
  readonly compared: number;
  readonly cheapestHere: readonly ShopItem[];
  /** Cheaper at another shop, or one the user would avoid here. */
  readonly elsewhere: readonly ShopItem[];
  /** No price of another shop to compare with, or no real difference. */
  readonly rest: readonly ShopItem[];
}

export interface Joined {
  readonly keys: readonly string[];
  readonly before: readonly ShopJoin[];
}

export interface ShopService {
  /** Every shop something was bought at, latest first. */
  shops(): Promise<Shop[]>;
  shop(key: string): Promise<ShopView>;
  /** What to know about each item at a shop; items with nothing to say are left out. */
  hints(shopKey: string, itemIds: readonly string[]): Promise<ReadonlyMap<string, ShopHint>>;
  /** An empty note without a rating takes it away. */
  setItemNote(itemId: string, shopKey: string, input: unknown): Promise<void>;
  setShopNote(shopKey: string, note: string): Promise<void>;
  /** The other name is this shop too. */
  join(otherKey: string, shopKey: string): Promise<Joined>;
  /** Takes a join back. With `before` empty, a joined name becomes its own shop again. */
  undoJoin(joined: Joined): Promise<void>;
}

const noteText = z
  .string()
  .trim()
  .max(SHOP_NOTE_MAX)
  .transform((text) => (text.length === 0 ? null : text));
const itemNoteSchema = z.object({ rating: z.enum(RATINGS).nullable(), note: noteText });

/** Purchases newest first, as the repository gives them. */
export function pricesWith(book: ShopBook, itemId: string, purchases: readonly ShownPurchase[], today: LocalDate): ItemPrices | null {
  return itemPrices([...purchases].reverse().map(book.resolve), today, book.avoidOf(itemId));
}

export function createShopService(deps: { readonly db: SqlExecutor; readonly clock?: Clock }): ShopService {
  const clock = deps.clock ?? systemClock;
  const today = () => toLocalDate(clock());

  function write<T>(task: (repo: ShopRepository, now: string, tx: SqlExecutor) => Promise<T>): Promise<T> {
    return deps.db.transaction((tx) => task(createShopRepository(tx), toUtcTimestamp(clock()), tx));
  }

  async function shopsOf(db: SqlExecutor, book: ShopBook): Promise<Shop[]> {
    const shops = new Map<string, Shop>();
    for (const entry of await createShoppingRepository(db).purchaseShops()) {
      const { merchant: name, merchantKey: key, boughtOn: lastOn } = book.resolve(entry);
      if (!shops.has(key)) shops.set(key, { key, name, lastOn });
    }
    return [...shops.values()];
  }

  return {
    async shops() {
      return shopsOf(deps.db, await createShopRepository(deps.db).book());
    },

    async shop(asked) {
      const shopping = createShoppingRepository(deps.db);
      const repo = createShopRepository(deps.db);
      const book = await repo.book();
      const key = book.keyOf(asked);
      const shop = (await shopsOf(deps.db, book)).find((entry) => entry.key === key);
      if (shop === undefined) throw new ShoppingError('NOT_FOUND');
      const purchases = (await shopping.purchasesBetween({ from: '0000-01-01', to: '9999-12-31' })).reverse();
      const byItem = groupBy(purchases, (purchase) => purchase.itemId);
      let compared = 0;
      const items = (await shopping.listItems()).flatMap((item): ShopItem[] => {
        const own = byItem.get(item.id) ?? [];
        const note = book.notesOf(item.id).get(key) ?? null;
        const boughtHere = own.find((purchase) => book.resolve(purchase).merchantKey === key);
        if (boughtHere === undefined && note === null) return [];
        const prices = pricesWith(book, item.id, own, today());
        const here = prices?.shops.find((entry) => entry.merchantKey === key);
        if (here?.recent === true && prices?.cheapest != null) compared++;
        return [{ item, unit: prices?.unit ?? null, priceMinor: here?.priceMinor ?? null, date: here?.date ?? boughtHere?.boughtOn ?? null, note, hint: priceHint(prices, key) }];
      });
      items.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
      const isElsewhere = ({ hint, note }: ShopItem) => hint?.kind === 'elsewhere' || note?.rating === 'avoid';
      const isCheapest = ({ hint }: ShopItem) => hint?.kind === 'cheapest';
      const names = new Map((await shopping.purchaseShops()).map((entry) => [entry.merchantKey, entry.merchant]));
      return {
        today: today(),
        shop,
        note: book.noteOf(key),
        joined: (await repo.joins()).flatMap((join) => (join.shopKey === key ? [{ key: join.merchantKey, name: names.get(join.merchantKey) ?? join.merchantKey }] : [])),
        compared,
        cheapestHere: items.filter(isCheapest),
        elsewhere: items.filter((entry) => !isCheapest(entry) && isElsewhere(entry)),
        rest: items.filter((entry) => !isCheapest(entry) && !isElsewhere(entry)),
      };
    },

    async hints(asked, itemIds) {
      const repo = createShoppingRepository(deps.db);
      const book = await createShopRepository(deps.db).book();
      const shopKey = book.keyOf(asked);
      const hints = new Map<string, ShopHint>();
      for (const itemId of new Set(itemIds)) {
        const prices = pricesWith(book, itemId, await repo.purchases(itemId), today());
        const hint: ShopHint = { note: book.notesOf(itemId).get(shopKey) ?? null, price: priceHint(prices, shopKey), unit: prices?.unit ?? null };
        if (hint.note !== null || hint.price !== null) hints.set(itemId, hint);
      }
      return hints;
    },

    setItemNote(itemId, shopKey, input) {
      return write(async (repo, now, tx) => {
        const values = itemNoteSchema.safeParse(input);
        if (!values.success || shopKey.length === 0) throw new ShoppingError('INVALID_INPUT');
        if ((await createShoppingRepository(tx).findItem(itemId)) === null) throw new ShoppingError('NOT_FOUND');
        const { rating, note } = values.data;
        if (rating !== null || note !== null) return repo.setItemNote(itemId, shopKey, { rating, note }, now);
        // One written under a joined name would show up again otherwise.
        const others = (await repo.joins()).filter((join) => join.shopKey === shopKey).map((join) => join.merchantKey);
        for (const key of [shopKey, ...others]) await repo.deleteItemNote(itemId, key);
      });
    },

    setShopNote(shopKey, text) {
      return write(async (repo, now) => {
        const note = noteText.safeParse(text);
        if (!note.success || shopKey.length === 0) throw new ShoppingError('INVALID_INPUT');
        if (note.data !== null) return repo.setShopNote(shopKey, note.data, now);
        const others = (await repo.joins()).filter((join) => join.shopKey === shopKey).map((join) => join.merchantKey);
        for (const key of [shopKey, ...others]) await repo.deleteShopNote(key);
      });
    },

    join(otherKey, shopKey) {
      return write(async (repo, now, tx) => {
        const shops = await shopsOf(tx, await repo.book());
        const keep = shops.find((shop) => shop.key === shopKey);
        if (keep === undefined || !shops.some((shop) => shop.key === otherKey)) throw new ShoppingError('NOT_FOUND');
        if (otherKey === shopKey) throw new ShoppingError('INVALID_INPUT');
        const before = (await repo.joins()).filter((join) => join.shopKey === otherKey);
        const keys = [otherKey, ...before.map((join) => join.merchantKey)];
        for (const merchantKey of keys) await repo.setJoin({ merchantKey, shopKey, shopName: keep.name }, now);
        return { keys, before };
      });
    },

    undoJoin({ keys, before }) {
      return write(async (repo, now) => {
        for (const key of keys) await repo.deleteJoin(key);
        for (const join of before) await repo.setJoin(join, now);
      });
    },
  };
}
