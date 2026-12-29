import type { SqlExecutor } from '@/db/sql-executor';
import type { LocalDate } from '@/domain/date/local-date';
import { shopBook, type ItemShopNote, type Rating, type ShopBook, type ShopJoin, type ShopNote } from '@/domain/shopping/shops';

export interface AskedItem {
  readonly itemId: string;
  readonly shopKey: string;
  readonly boughtOn: LocalDate;
}

export interface ShopRepository {
  joins(): Promise<ShopJoin[]>;
  /** Also moves a name that was joined to another shop. */
  setJoin(join: ShopJoin, now: string): Promise<void>;
  deleteJoin(merchantKey: string): Promise<void>;
  setItemNote(itemId: string, shopKey: string, note: ShopNote, now: string): Promise<void>;
  deleteItemNote(itemId: string, shopKey: string): Promise<void>;
  /** Shops where only the other item has a note; these notes go to `itemId`. */
  moveItemNotes(otherId: string, itemId: string, now: string, only?: readonly string[]): Promise<string[]>;
  /** What "How were these?" has asked about (D-311). */
  asked(): Promise<AskedItem[]>;
  setAsked(entry: AskedItem, now: string): Promise<void>;
  deleteAsked(itemId: string, shopKey: string): Promise<void>;
  setShopNote(shopKey: string, note: string, now: string): Promise<void>;
  deleteShopNote(shopKey: string): Promise<void>;
  book(): Promise<ShopBook>;
}

export function createShopRepository(db: SqlExecutor): ShopRepository {
  const joins = () => db.getAll<ShopJoin>('SELECT merchant_key AS merchantKey, shop_key AS shopKey, shop_name AS shopName FROM shop_joins ORDER BY merchant_key');
  return {
    joins,
    async setJoin({ merchantKey, shopKey, shopName }, now) {
      await db.run(
        `INSERT INTO shop_joins (merchant_key, shop_key, shop_name, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (merchant_key) DO UPDATE SET shop_key = excluded.shop_key, shop_name = excluded.shop_name`,
        [merchantKey, shopKey, shopName, now],
      );
    },
    async deleteJoin(merchantKey) {
      await db.run('DELETE FROM shop_joins WHERE merchant_key = ?', [merchantKey]);
    },
    async setItemNote(itemId, shopKey, { rating, note }, now) {
      await db.run(
        `INSERT INTO item_shop_notes (item_id, shop_key, rating, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (item_id, shop_key) DO UPDATE SET rating = excluded.rating, note = excluded.note, updated_at = excluded.updated_at`,
        [itemId, shopKey, rating, note, now, now],
      );
    },
    async deleteItemNote(itemId, shopKey) {
      await db.run('DELETE FROM item_shop_notes WHERE item_id = ? AND shop_key = ?', [itemId, shopKey]);
    },
    async moveItemNotes(otherId, itemId, now, only) {
      const rows = await db.getAll<{ shop_key: string }>(
        `SELECT shop_key FROM item_shop_notes WHERE item_id = ? AND shop_key NOT IN (SELECT shop_key FROM item_shop_notes WHERE item_id = ?) ORDER BY shop_key`,
        [otherId, itemId],
      );
      const keys = rows.map((row) => row.shop_key).filter((key) => only === undefined || only.includes(key));
      for (const key of keys) await db.run('UPDATE item_shop_notes SET item_id = ?, updated_at = ? WHERE item_id = ? AND shop_key = ?', [itemId, now, otherId, key]);
      return keys;
    },
    async asked() {
      return db.getAll<AskedItem>('SELECT item_id AS itemId, shop_key AS shopKey, bought_on AS boughtOn FROM shop_questions ORDER BY bought_on, item_id');
    },
    async setAsked({ itemId, shopKey, boughtOn }, now) {
      await db.run('INSERT INTO shop_questions (item_id, shop_key, bought_on, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (item_id, shop_key) DO NOTHING', [itemId, shopKey, boughtOn, now]);
    },
    async deleteAsked(itemId, shopKey) {
      await db.run('DELETE FROM shop_questions WHERE item_id = ? AND shop_key = ?', [itemId, shopKey]);
    },
    async setShopNote(shopKey, note, now) {
      await db.run(
        `INSERT INTO shop_notes (shop_key, note, created_at, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (shop_key) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
        [shopKey, note, now, now],
      );
    },
    async deleteShopNote(shopKey) {
      await db.run('DELETE FROM shop_notes WHERE shop_key = ?', [shopKey]);
    },
    async book() {
      const itemNotes = await db.getAll<ItemShopNote & { rating: Rating | null }>(
        'SELECT item_id AS itemId, shop_key AS shopKey, rating, note FROM item_shop_notes ORDER BY updated_at DESC, shop_key',
      );
      const shopNotes = await db.getAll<{ shopKey: string; note: string }>('SELECT shop_key AS shopKey, note FROM shop_notes ORDER BY updated_at DESC, shop_key');
      return shopBook(await joins(), itemNotes, shopNotes);
    },
  };
}
