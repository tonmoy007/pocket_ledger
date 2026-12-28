import type { LocalDate } from '@/domain/date/local-date';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { isItemUnit, type ItemAmount } from '@/domain/shopping/amount';
import type { GroceryEntry } from '@/domain/shopping/item-report';
import type { DateRange } from '@/domain/transaction/transaction-query';

import type { SqlExecutor } from '../sql-executor';

/** The shopping list, its items and their purchases (migration 013). Only reviewed, parameterised SQL. */

export interface ItemRecord {
  readonly id: string;
  readonly builtinKey: string | null;
  readonly name: string | null;
  readonly icon: string | null;
  /** What kind of thing it is (`ITEM_KINDS`), or null when nobody knows. */
  readonly itemKind: string | null;
  readonly usualUnit: ItemAmount['unit'] | null;
  /** Suggestions for this item are on. */
  readonly suggest: boolean;
  /** The user's own rhythm, over the detected one. */
  readonly buyEveryDays: number | null;
}

/** What "Not now" left behind. Cleared by the next purchase. */
export interface SkipState {
  readonly hiddenUntil: string | null;
  readonly skips: number;
}

export interface NewItem {
  readonly id: string;
  readonly builtinKey: string | null;
  readonly name: string | null;
  readonly categoryId: string | null;
  readonly itemKind: string | null;
  readonly usualUnit: ItemAmount['unit'] | null;
}

export type NameSource = 'builtin' | 'typed' | 'receipt';

export interface ItemNameRecord {
  readonly nameKey: string;
  readonly itemId: string;
  readonly label: string;
  readonly source: NameSource;
}

export type RowState = 'open' | 'ticked' | 'cleared' | 'removed';

export interface ListRow {
  readonly id: string;
  readonly itemId: string;
  readonly amount: ItemAmount | null;
  readonly brand: string | null;
  readonly expectedMinor: number | null;
  readonly state: RowState;
}

/** When and where a ticked row was bought. */
export interface TickFacts {
  readonly rowId: string;
  readonly boughtOn: string;
  readonly merchant: string | null;
  readonly paidMinor: number | null;
}

export interface ItemUse {
  readonly itemId: string;
  /** Days it was bought on; two purchases on one day count once. */
  readonly times: number;
  readonly lastOn: string;
}

export interface Purchase {
  readonly id: string;
  readonly itemId: string;
  readonly boughtOn: string;
  readonly amount: ItemAmount | null;
  readonly source: 'tick' | 'receipt' | 'typed';
}

/** A purchase as the screens show it: what a deleted receipt added is left out. */
export interface ShownPurchase extends Purchase {
  readonly paidMinor: number | null;
  readonly merchant: string | null;
  readonly merchantKey: string | null;
  readonly receiptId: string | null;
  /** The entry whose typed item list it is on (D-271). */
  readonly entryId: string | null;
  /** The list row it was ticked from. */
  readonly rowId: string | null;
  readonly lineId: string | null;
  /** The name on the receipt line or in the typed list. */
  readonly printed: string | null;
  /** The user said that its unusual price is of the same kind (D-302). */
  readonly priceChecked: boolean;
}

/** A line of a live receipt that cost something, with the item it counts for. */
export interface ReceiptLineRecord {
  readonly lineId: string;
  readonly receiptId: string;
  readonly boughtOn: string;
  readonly merchant: string | null;
  readonly name: string;
  readonly quantity: number | null;
  readonly totalMinor: number;
  readonly discountMinor: number | null;
  readonly itemKind: string | null;
  /** Null while unmatched, and when its item was removed. */
  readonly itemId: string | null;
}

/** A priced line of a receipt or typed list behind a live expense, with the item it is matched to. */
export interface BoughtLineRecord {
  readonly name: string;
  /** Without the discount printed on the line. */
  readonly totalMinor: number;
  readonly receiptId: string;
  /** The day of the entry; of the earliest one when entries share the receipt, so a line counts once. */
  readonly boughtOn: string;
  readonly amount: ItemAmount | null;
  /** Null while unmatched, and when its item was removed. */
  readonly item: { readonly id: string; readonly name: string | null; readonly builtinKey: string | null; readonly icon: string | null } | null;
}

export interface LinePurchase {
  readonly id: string;
  readonly itemId: string;
  readonly boughtOn: string;
  readonly source: Purchase['source'];
  readonly shoppingItemId: string | null;
}

export interface LineFacts {
  readonly lineId: string;
  readonly amount: ItemAmount | null;
  readonly paidMinor: number;
  readonly merchant: string | null;
}

interface AmountColumns {
  amount_base: number | null;
  unit: string | null;
}
interface ItemRow {
  id: string;
  builtin_key: string | null;
  name: string | null;
  icon: string | null;
  item_kind: string | null;
  usual_unit: string | null;
  suggest: number;
  buy_every_days: number | null;
}
interface ShoppingRow extends AmountColumns {
  id: string;
  item_id: string;
  brand: string | null;
  expected_minor: number | null;
  state: RowState;
}
interface NameRow {
  name_key: string;
  item_id: string;
  label: string;
  source: NameSource;
}
interface PurchaseRow extends AmountColumns {
  id: string;
  item_id: string;
  bought_on: string;
  source: Purchase['source'];
}
interface ShownPurchaseRow extends PurchaseRow {
  paid_minor: number | null;
  merchant: string | null;
  merchant_key: string | null;
  receipt_id: string | null;
  entry_id: string | null;
  row_id: string | null;
  line_id: string | null;
  printed: string | null;
  price_checked: number;
}

function toAmount(row: AmountColumns): ItemAmount | null {
  return row.amount_base !== null && row.unit !== null && isItemUnit(row.unit) ? { base: row.amount_base, unit: row.unit } : null;
}

function toItem(row: ItemRow): ItemRecord {
  return { id: row.id, builtinKey: row.builtin_key, name: row.name, icon: row.icon, itemKind: row.item_kind, usualUnit: row.usual_unit !== null && isItemUnit(row.usual_unit) ? row.usual_unit : null, suggest: row.suggest === 1, buyEveryDays: row.buy_every_days };
}

function toListRow(row: ShoppingRow): ListRow {
  return { id: row.id, itemId: row.item_id, amount: toAmount(row), brand: row.brand, expectedMinor: row.expected_minor, state: row.state };
}

function toName(row: NameRow): ItemNameRecord {
  return { nameKey: row.name_key, itemId: row.item_id, label: row.label, source: row.source };
}

function merchantKeyOf(merchant: string | null): string | null {
  return merchant === null ? null : toMerchantKey(merchant);
}

function toPurchase(row: PurchaseRow): Purchase {
  return { id: row.id, itemId: row.item_id, boughtOn: row.bought_on, amount: toAmount(row), source: row.source };
}

/**
 * Purchases as they count now. A deleted receipt can come back with Undo, so nothing is erased with
 * it: what it added is left out here, and a tick it had joined shows its own amount again (D-225).
 */
const SHOWN_PURCHASES = `(
  SELECT p.id, p.item_id, p.bought_on, p.source, p.created_at, p.rowid AS seq, p.shopping_item_id AS row_id, p.price_checked,
         CASE WHEN r.deleted_at IS NULL THEN l.id END AS line_id,
         CASE WHEN r.deleted_at IS NULL THEN l.name END AS printed,
         CASE WHEN r.deleted_at IS NULL THEN p.amount_base ELSE s.amount_base END AS amount_base,
         CASE WHEN r.deleted_at IS NULL THEN p.unit ELSE s.unit END AS unit,
         CASE WHEN r.deleted_at IS NULL THEN p.paid_minor END AS paid_minor,
         CASE WHEN r.deleted_at IS NULL THEN p.merchant END AS merchant,
         CASE WHEN r.deleted_at IS NULL THEN p.merchant_key END AS merchant_key,
         CASE WHEN r.deleted_at IS NULL AND r.typed = 0 THEN r.id END AS receipt_id,
         CASE WHEN r.deleted_at IS NULL AND r.typed = 1 THEN (SELECT x.transaction_id FROM transaction_receipts x WHERE x.receipt_id = r.id AND x.deleted_at IS NULL) END AS entry_id
    FROM item_purchases p
    LEFT JOIN receipt_items l ON l.id = p.receipt_item_id
    LEFT JOIN receipts r ON r.id = l.receipt_id
    LEFT JOIN shopping_items s ON s.id = p.shopping_item_id
   WHERE p.source <> 'receipt' OR r.deleted_at IS NULL
)`;
/** A purchase no live receipt line has joined yet. */
const UNJOINED = `(p.receipt_item_id IS NULL OR p.receipt_item_id IN
  (SELECT l.id FROM receipt_items l JOIN receipts r ON r.id = l.receipt_id WHERE r.deleted_at IS NOT NULL))`;

export interface PurchaseShop {
  readonly merchant: string;
  readonly merchantKey: string;
  readonly boughtOn: LocalDate;
}

export interface ShoppingRepository {
  listItems(): Promise<ItemRecord[]>;
  findItem(id: string): Promise<ItemRecord | null>;
  findItemByBuiltin(builtinKey: string): Promise<ItemRecord | null>;
  insertItem(item: NewItem, now: string): Promise<void>;
  setItemName(id: string, name: string, now: string): Promise<void>;
  setItemIcon(id: string, icon: string | null, now: string): Promise<void>;
  /** Also forgets earlier "Not now" answers. */
  setSuggesting(id: string, suggest: boolean, buyEveryDays: number | null, now: string): Promise<void>;
  skipStates(): Promise<ReadonlyMap<string, SkipState>>;
  setSkipState(id: string, state: SkipState, now: string): Promise<void>;
  setItemDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;

  listNames(itemId?: string): Promise<ItemNameRecord[]>;
  findName(nameKey: string): Promise<ItemNameRecord | null>;
  /** Adds a name unless another item has it already. Returns whether it was added. */
  addName(name: ItemNameRecord, now: string): Promise<boolean>;
  /** Takes one name off its item. */
  deleteName(nameKey: string): Promise<void>;
  deleteNames(itemId: string): Promise<void>;
  moveName(nameKey: string, itemId: string): Promise<void>;

  images(): Promise<Map<string, string>>;
  image(itemId: string): Promise<string | null>;
  saveImage(itemId: string, jpegBase64: string, now: string): Promise<void>;
  deleteImage(itemId: string): Promise<void>;

  keptApart(): Promise<{ readonly a: string; readonly b: string }[]>;
  keepApart(a: string, b: string, now: string): Promise<void>;

  /** Open and ticked rows, oldest first. */
  listRows(): Promise<ListRow[]>;
  findRow(id: string): Promise<ListRow | null>;
  findOpenRow(itemId: string): Promise<ListRow | null>;
  insertRow(row: { readonly id: string; readonly itemId: string; readonly amount: ItemAmount | null }, now: string): Promise<void>;
  updateRow(id: string, values: { readonly amount: ItemAmount | null; readonly brand: string | null; readonly expectedMinor: number | null }, now: string): Promise<void>;
  setRowState(id: string, state: RowState, now: string): Promise<void>;
  moveRow(id: string, itemId: string, now: string): Promise<void>;
  /** Open and ticked rows of one item. */
  rowsOf(itemId: string): Promise<ListRow[]>;
  /** Every row of an item, whatever its state. */
  allRowIds(itemId: string): Promise<string[]>;

  insertPurchase(purchase: Purchase & { readonly shoppingItemId: string | null }, now: string): Promise<void>;
  /** Removes what a tick wrote. A purchase that a receipt line has joined stays, as the receipt's. */
  deleteTick(shoppingItemId: string): Promise<void>;
  setTickAmount(shoppingItemId: string, amount: ItemAmount | null, now: string): Promise<void>;
  /** Day and shop of what was ticked from these rows and is on no receipt yet. */
  tickFacts(rowIds: readonly string[]): Promise<TickFacts[]>;
  setTickFacts(facts: TickFacts, now: string): Promise<void>;
  /** Shops of recent expenses in a category, latest first. */
  recentShops(categoryId: string, limit: number): Promise<string[]>;
  /** Every named shop an item was bought at, latest first, by its latest name. */
  purchaseShops(): Promise<PurchaseShop[]>;
  purchases(itemId: string): Promise<ShownPurchase[]>;
  /** Purchases of every item in a period, oldest first. */
  purchasesBetween(range: DateRange): Promise<ShownPurchase[]>;
  /** Priced lines behind the expenses of a period, oldest first. */
  boughtLines(range: DateRange): Promise<BoughtLineRecord[]>;
  /** The expenses of a period that have a receipt or a typed list, with those lists. */
  listedEntries(range: DateRange): Promise<GroceryEntry[]>;
  /** What each expense entry counts under a category in a period (D-270), with the live receipts it is linked to. */
  categoryEntries(categoryId: string, range: DateRange): Promise<GroceryEntry[]>;
  /** Item prices on each live receipt, without the lines that count under another category. */
  pricedByReceipt(categoryId: string): Promise<ReadonlyMap<string, number>>;
  /** Every purchase of an item, also those of deleted receipts. */
  allPurchaseIds(itemId: string): Promise<string[]>;
  movePurchase(id: string, itemId: string, now: string): Promise<void>;
  /** Returns whether there was such a purchase. */
  setPriceChecked(id: string, checked: boolean, now: string): Promise<boolean>;
  uses(): Promise<ItemUse[]>;
  /** The day and amount of every purchase that counts, for finding rhythms. */
  purchaseDays(): Promise<{ readonly itemId: string; readonly boughtOn: string; readonly amount: ItemAmount | null }[]>;
  lastAmount(itemId: string): Promise<ItemAmount | null>;

  /** Lines of one receipt, or of every live receipt, newest receipt first. */
  receiptLines(receiptId?: string): Promise<ReceiptLineRecord[]>;
  linePurchase(lineId: string): Promise<LinePurchase | null>;
  /** The item's purchases that lines of this receipt wrote or joined. */
  /** Purchases a receipt added itself (not the user's own ticks) on a day. */
  receiptPurchaseIds(receiptId: string, day: string): Promise<string[]>;
  setPurchaseDay(id: string, day: string, now: string): Promise<void>;
  purchasesOnReceipt(receiptId: string, itemId: string): Promise<LinePurchase[]>;
  /** The user's own purchase of this item closest to a day, at most one day away, not on a receipt yet. */
  tickNear(itemId: string, day: string): Promise<LinePurchase | null>;
  joinLine(purchaseId: string, line: LineFacts, now: string): Promise<void>;
  insertLinePurchase(purchase: { readonly id: string; readonly itemId: string; readonly boughtOn: string }, line: LineFacts, now: string): Promise<void>;
  /** Makes a joined tick the user's own again, with the amount on its row. */
  leaveLine(purchaseId: string, now: string): Promise<void>;
  deletePurchase(id: string): Promise<void>;
  /** A receipt's purchase that a row just ticked can be: bought today or yesterday, no row yet. */
  receiptPurchaseNear(itemId: string, day: string): Promise<LinePurchase | null>;
  setPurchaseRow(purchaseId: string, rowId: string, source: Purchase['source'], now: string): Promise<void>;
  rowCreatedAt(rowId: string): Promise<string | null>;

  receiptNames(): Promise<Map<string, string | null>>;
  setReceiptName(nameKey: string, itemId: string | null, now: string): Promise<void>;
  deleteReceiptName(nameKey: string): Promise<void>;
}

/** One entry for each id, with every receipt it is linked to. */
function toEntries(rows: readonly { readonly id: string; readonly amount_minor: number; readonly receipt_id: string | null }[]): GroceryEntry[] {
  const entries = new Map<string, { amountMinor: number; receiptIds: string[] }>();
  for (const row of rows) {
    const entry = entries.get(row.id) ?? { amountMinor: row.amount_minor, receiptIds: [] };
    if (row.receipt_id !== null) entry.receiptIds.push(row.receipt_id);
    entries.set(row.id, entry);
  }
  return [...entries.values()];
}

const ITEM_COLUMNS = 'id, builtin_key, name, icon, item_kind, usual_unit, suggest, buy_every_days';
const LINE_PURCHASE = 'p.id, p.item_id AS itemId, p.bought_on AS boughtOn, p.source, p.shopping_item_id AS shoppingItemId';
const ROW_COLUMNS = 'id, item_id, amount_base, unit, brand, expected_minor, state';

/** Buying an item again ends its "Not now". An older purchase added later does not. */
async function forgetSkips(db: SqlExecutor, itemId: string, boughtOn: string): Promise<void> {
  await db.run(
    `UPDATE items SET hidden_until = NULL, skips = 0
      WHERE id = ? AND (skips > 0 OR hidden_until IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM ${SHOWN_PURCHASES} WHERE item_id = items.id AND bought_on > ?)`,
    [itemId, boughtOn],
  );
}

const SHOWN_COLUMNS = 'id, item_id, bought_on, amount_base, unit, source, paid_minor, merchant, merchant_key, receipt_id, entry_id, row_id, line_id, printed, price_checked';

function toShownPurchase(row: ShownPurchaseRow): ShownPurchase {
  return { ...toPurchase(row), paidMinor: row.paid_minor, merchant: row.merchant, merchantKey: row.merchant_key, receiptId: row.receipt_id, entryId: row.entry_id, rowId: row.row_id, lineId: row.line_id, printed: row.printed, priceChecked: row.price_checked === 1 };
}

export function createShoppingRepository(db: SqlExecutor): ShoppingRepository {
  return {
    async listItems() {
      return (await db.getAll<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE deleted_at IS NULL ORDER BY created_at, rowid`)).map(toItem);
    },
    async findItem(id) {
      const row = await db.getFirst<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ? AND deleted_at IS NULL`, [id]);
      return row === null ? null : toItem(row);
    },
    async findItemByBuiltin(builtinKey) {
      const row = await db.getFirst<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE builtin_key = ? AND deleted_at IS NULL`, [builtinKey]);
      return row === null ? null : toItem(row);
    },
    async insertItem(item, now) {
      await db.run('INSERT INTO items (id, builtin_key, name, category_id, item_kind, usual_unit, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        item.id,
        item.builtinKey,
        item.name,
        item.categoryId,
        item.itemKind,
        item.usualUnit,
        now,
        now,
      ]);
    },
    async setItemName(id, name, now) {
      await db.run('UPDATE items SET name = ?, updated_at = ? WHERE id = ?', [name, now, id]);
    },
    async setItemIcon(id, icon, now) {
      await db.run('UPDATE items SET icon = ?, updated_at = ? WHERE id = ?', [icon, now, id]);
    },
    async setSuggesting(id, suggest, buyEveryDays, now) {
      await db.run('UPDATE items SET suggest = ?, buy_every_days = ?, hidden_until = NULL, skips = 0, updated_at = ? WHERE id = ?', [suggest ? 1 : 0, buyEveryDays, now, id]);
    },
    async skipStates() {
      const rows = await db.getAll<SkipState & { id: string }>('SELECT id, hidden_until AS hiddenUntil, skips FROM items WHERE deleted_at IS NULL AND (skips > 0 OR hidden_until IS NOT NULL)');
      return new Map(rows.map(({ id, hiddenUntil, skips }) => [id, { hiddenUntil, skips }]));
    },
    async setSkipState(id, { hiddenUntil, skips }, now) {
      await db.run('UPDATE items SET hidden_until = ?, skips = ?, updated_at = ? WHERE id = ?', [hiddenUntil, skips, now, id]);
    },
    async setItemDeleted(id, deletedAt, now) {
      await db.run('UPDATE items SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async listNames(itemId) {
      const rows =
        itemId === undefined
          ? await db.getAll<NameRow>('SELECT name_key, item_id, label, source FROM item_names ORDER BY rowid')
          : await db.getAll<NameRow>('SELECT name_key, item_id, label, source FROM item_names WHERE item_id = ? ORDER BY rowid', [itemId]);
      return rows.map(toName);
    },
    async findName(nameKey) {
      const row = await db.getFirst<NameRow>('SELECT name_key, item_id, label, source FROM item_names WHERE name_key = ?', [nameKey]);
      return row === null ? null : toName(row);
    },
    async addName(name, now) {
      const result = await db.run('INSERT INTO item_names (name_key, item_id, label, source, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name_key) DO NOTHING', [
        name.nameKey,
        name.itemId,
        name.label,
        name.source,
        now,
      ]);
      return result.changes === 1;
    },
    async deleteName(nameKey) {
      await db.run('DELETE FROM item_names WHERE name_key = ?', [nameKey]);
    },
    async deleteNames(itemId) {
      await db.run('DELETE FROM item_names WHERE item_id = ?', [itemId]);
    },
    async moveName(nameKey, itemId) {
      await db.run('UPDATE item_names SET item_id = ? WHERE name_key = ?', [itemId, nameKey]);
    },

    async images() {
      const rows = await db.getAll<{ item_id: string; jpeg_base64: string }>(
        'SELECT m.item_id, m.jpeg_base64 FROM item_images m JOIN items i ON i.id = m.item_id WHERE i.deleted_at IS NULL',
      );
      return new Map(rows.map((row) => [row.item_id, row.jpeg_base64]));
    },
    async image(itemId) {
      return (await db.getFirst<{ jpeg_base64: string }>('SELECT jpeg_base64 FROM item_images WHERE item_id = ?', [itemId]))?.jpeg_base64 ?? null;
    },
    async saveImage(itemId, jpegBase64, now) {
      await db.run(
        `INSERT INTO item_images (item_id, jpeg_base64, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (item_id) DO UPDATE SET jpeg_base64 = excluded.jpeg_base64, updated_at = excluded.updated_at`,
        [itemId, jpegBase64, now],
      );
    },
    async deleteImage(itemId) {
      await db.run('DELETE FROM item_images WHERE item_id = ?', [itemId]);
    },

    async keptApart() {
      return (await db.getAll<{ item_a: string; item_b: string }>('SELECT item_a, item_b FROM items_kept_apart')).map((row) => ({ a: row.item_a, b: row.item_b }));
    },
    async keepApart(a, b, now) {
      const [first, second] = a < b ? [a, b] : [b, a];
      await db.run('INSERT INTO items_kept_apart (item_a, item_b, created_at) VALUES (?, ?, ?) ON CONFLICT (item_a, item_b) DO NOTHING', [first, second, now]);
    },

    async listRows() {
      return (await db.getAll<ShoppingRow>(`SELECT ${ROW_COLUMNS} FROM shopping_items WHERE state IN ('open', 'ticked') ORDER BY created_at, rowid`)).map(toListRow);
    },
    async findRow(id) {
      const row = await db.getFirst<ShoppingRow>(`SELECT ${ROW_COLUMNS} FROM shopping_items WHERE id = ?`, [id]);
      return row === null ? null : toListRow(row);
    },
    async findOpenRow(itemId) {
      const row = await db.getFirst<ShoppingRow>(`SELECT ${ROW_COLUMNS} FROM shopping_items WHERE item_id = ? AND state = 'open'`, [itemId]);
      return row === null ? null : toListRow(row);
    },
    async insertRow(row, now) {
      await db.run("INSERT INTO shopping_items (id, item_id, amount_base, unit, state, created_at, updated_at) VALUES (?, ?, ?, ?, 'open', ?, ?)", [
        row.id,
        row.itemId,
        row.amount?.base ?? null,
        row.amount?.unit ?? null,
        now,
        now,
      ]);
    },
    async updateRow(id, values, now) {
      await db.run('UPDATE shopping_items SET amount_base = ?, unit = ?, brand = ?, expected_minor = ?, updated_at = ? WHERE id = ?', [
        values.amount?.base ?? null,
        values.amount?.unit ?? null,
        values.brand,
        values.expectedMinor,
        now,
        id,
      ]);
    },
    async setRowState(id, state, now) {
      // `ticked_at` is kept when the row is cleared, and goes when it is opened again.
      await db.run(
        "UPDATE shopping_items SET state = ?, ticked_at = CASE ? WHEN 'ticked' THEN COALESCE(ticked_at, ?) WHEN 'open' THEN NULL ELSE ticked_at END, updated_at = ? WHERE id = ?",
        [state, state, now, now, id],
      );
    },
    async moveRow(id, itemId, now) {
      await db.run('UPDATE shopping_items SET item_id = ?, updated_at = ? WHERE id = ?', [itemId, now, id]);
    },
    async rowsOf(itemId) {
      return (await db.getAll<ShoppingRow>(`SELECT ${ROW_COLUMNS} FROM shopping_items WHERE item_id = ? AND state IN ('open', 'ticked') ORDER BY created_at, rowid`, [itemId])).map(toListRow);
    },
    async allRowIds(itemId) {
      return (await db.getAll<{ id: string }>('SELECT id FROM shopping_items WHERE item_id = ? ORDER BY rowid', [itemId])).map((row) => row.id);
    },

    async insertPurchase(purchase, now) {
      await db.run(
        'INSERT INTO item_purchases (id, item_id, bought_on, amount_base, unit, source, shopping_item_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [purchase.id, purchase.itemId, purchase.boughtOn, purchase.amount?.base ?? null, purchase.amount?.unit ?? null, purchase.source, purchase.shoppingItemId, now, now],
      );
      await forgetSkips(db, purchase.itemId, purchase.boughtOn);
    },
    async deleteTick(shoppingItemId) {
      await db.run(`DELETE FROM item_purchases WHERE id IN (SELECT p.id FROM item_purchases p WHERE p.shopping_item_id = ? AND p.source = 'tick' AND ${UNJOINED})`, [shoppingItemId]);
      await db.run("UPDATE item_purchases SET source = 'receipt', shopping_item_id = NULL WHERE shopping_item_id = ?", [shoppingItemId]);
    },
    async setTickAmount(shoppingItemId, amount, now) {
      await db.run("UPDATE item_purchases SET amount_base = ?, unit = ?, updated_at = ? WHERE shopping_item_id = ? AND source = 'tick' AND receipt_item_id IS NULL", [
        amount?.base ?? null,
        amount?.unit ?? null,
        now,
        shoppingItemId,
      ]);
    },
    async tickFacts(rowIds) {
      const facts: TickFacts[] = [];
      for (const rowId of rowIds) {
        const row = await db.getFirst<TickFacts>(
          "SELECT shopping_item_id AS rowId, bought_on AS boughtOn, merchant, paid_minor AS paidMinor FROM item_purchases WHERE shopping_item_id = ? AND source = 'tick' AND receipt_item_id IS NULL",
          [rowId],
        );
        if (row !== null) facts.push(row);
      }
      return facts;
    },
    async setTickFacts({ rowId, boughtOn, merchant, paidMinor }, now) {
      await db.run(
        "UPDATE item_purchases SET bought_on = ?, merchant = ?, merchant_key = ?, paid_minor = ?, updated_at = ? WHERE shopping_item_id = ? AND source = 'tick' AND receipt_item_id IS NULL",
        [boughtOn, merchant, merchantKeyOf(merchant), paidMinor, now, rowId],
      );
    },
    async recentShops(categoryId, limit) {
      // SQLite takes the other columns of a MAX() query from the row that has it.
      const rows = await db.getAll<{ merchant: string }>(
        `SELECT merchant, MAX(transaction_date || created_at) AS latest FROM transactions
          WHERE type = 'expense' AND category_id = ? AND merchant IS NOT NULL AND merchant_key IS NOT NULL AND deleted_at IS NULL
          GROUP BY merchant_key ORDER BY latest DESC LIMIT ?`,
        [categoryId, limit],
      );
      return rows.map((row) => row.merchant);
    },
    async purchaseShops() {
      // The outer MAX() picks the row, so the name is the latest one.
      return db.getAll<PurchaseShop>(
        `SELECT merchant, merchant_key AS merchantKey, MAX(bought_on) AS boughtOn FROM ${SHOWN_PURCHASES}
          WHERE merchant IS NOT NULL AND merchant_key IS NOT NULL GROUP BY merchant_key ORDER BY boughtOn DESC, merchant_key`,
      );
    },
    async purchases(itemId) {
      const rows = await db.getAll<ShownPurchaseRow>(
        `SELECT ${SHOWN_COLUMNS} FROM ${SHOWN_PURCHASES} WHERE item_id = ? ORDER BY bought_on DESC, created_at DESC, seq DESC`,
        [itemId],
      );
      return rows.map(toShownPurchase);
    },
    async purchasesBetween({ from, to }) {
      const rows = await db.getAll<ShownPurchaseRow>(`SELECT ${SHOWN_COLUMNS} FROM ${SHOWN_PURCHASES} WHERE bought_on BETWEEN ? AND ? ORDER BY bought_on, seq`, [from, to]);
      return rows.map(toShownPurchase);
    },
    async boughtLines({ from, to }) {
      const rows = await db.getAll<{
        name: string; total_minor: number; receipt_id: string; day: string; amount_base: number | null; unit: string | null;
        item_id: string | null; item_name: string | null; builtin_key: string | null; icon: string | null;
      }>(
        `SELECT l.name, l.total_minor - COALESCE(l.discount_minor, 0) AS total_minor, l.receipt_id, e.day, p.amount_base, p.unit, i.id AS item_id, i.name AS item_name, i.builtin_key, i.icon
           FROM (SELECT x.receipt_id, MIN(t.transaction_date) AS day
                   FROM transaction_receipts x
                   JOIN transactions t ON t.id = x.transaction_id
                  WHERE x.deleted_at IS NULL AND t.deleted_at IS NULL AND t.type = 'expense'
                  GROUP BY x.receipt_id) e
           JOIN receipts r ON r.id = e.receipt_id AND r.deleted_at IS NULL
           JOIN receipt_items l ON l.receipt_id = r.id AND l.total_minor > 0
           LEFT JOIN item_purchases p ON p.receipt_item_id = l.id
           LEFT JOIN items i ON i.id = p.item_id AND i.deleted_at IS NULL
          WHERE e.day BETWEEN ? AND ?
          ORDER BY e.day, r.created_at, r.id, l.line_no`,
        [from, to],
      );
      return rows.map((row) => ({
        name: row.name,
        totalMinor: row.total_minor,
        receiptId: row.receipt_id,
        boughtOn: row.day,
        amount: row.amount_base !== null && row.unit !== null && isItemUnit(row.unit) ? { base: row.amount_base, unit: row.unit } : null,
        item: row.item_id === null ? null : { id: row.item_id, name: row.item_name, builtinKey: row.builtin_key, icon: row.icon },
      }));
    },
    async listedEntries({ from, to }) {
      const rows = await db.getAll<{ id: string; amount_minor: number; receipt_id: string }>(
        `SELECT t.id, t.amount_minor, r.id AS receipt_id
           FROM transactions t
           JOIN transaction_receipts x ON x.transaction_id = t.id AND x.deleted_at IS NULL
           JOIN receipts r ON r.id = x.receipt_id AND r.deleted_at IS NULL
          WHERE t.deleted_at IS NULL AND t.type = 'expense' AND t.transaction_date BETWEEN ? AND ?
          ORDER BY t.transaction_date, t.id, x.created_at, r.id`,
        [from, to],
      );
      return toEntries(rows);
    },
    async categoryEntries(categoryId, { from, to }) {
      const rows = await db.getAll<{ id: string; amount_minor: number; receipt_id: string | null }>(
        `SELECT t.transaction_id AS id, t.amount_minor, r.id AS receipt_id
           FROM category_spending t
           LEFT JOIN transaction_receipts l ON l.transaction_id = t.transaction_id AND l.deleted_at IS NULL
           LEFT JOIN receipts r ON r.id = l.receipt_id AND r.deleted_at IS NULL
          WHERE t.deleted_at IS NULL AND t.type = 'expense' AND t.category_id = ? AND t.transaction_date BETWEEN ? AND ?
          ORDER BY t.transaction_date, t.transaction_id, l.created_at, r.id`,
        [categoryId, from, to],
      );
      return toEntries(rows);
    },
    async pricedByReceipt(categoryId) {
      const rows = await db.getAll<{ receipt_id: string; total: number }>(
        `SELECT l.receipt_id, SUM(p.paid_minor) AS total
           FROM item_purchases p
           JOIN items i ON i.id = p.item_id AND i.deleted_at IS NULL
           JOIN receipt_items l ON l.id = p.receipt_item_id
           JOIN receipts r ON r.id = l.receipt_id AND r.deleted_at IS NULL
          WHERE p.paid_minor IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM transaction_receipts x JOIN transactions t ON t.id = x.transaction_id
               WHERE x.receipt_id = l.receipt_id AND x.deleted_at IS NULL AND t.deleted_at IS NULL
                 AND t.type = 'expense'
                 -- The same rule as the entry's category amounts: a line still to check counts under the entry.
                 AND CASE WHEN EXISTS (SELECT 1 FROM entry_categories e WHERE e.transaction_id = t.id)
                          THEN CASE WHEN l.category_id IS NULL OR l.category_band IS 'unsure' THEN t.category_id ELSE l.category_id END <> ?
                          ELSE t.category_id = l.category_id AND t.category_id <> ? END)
          GROUP BY l.receipt_id`,
        [categoryId, categoryId],
      );
      return new Map(rows.map((row) => [row.receipt_id, row.total]));
    },
    async allPurchaseIds(itemId) {
      return (await db.getAll<{ id: string }>('SELECT id FROM item_purchases WHERE item_id = ? ORDER BY rowid', [itemId])).map((row) => row.id);
    },
    async movePurchase(id, itemId, now) {
      await db.run('UPDATE item_purchases SET item_id = ?, updated_at = ? WHERE id = ?', [itemId, now, id]);
    },
    async setPriceChecked(id, checked, now) {
      return (await db.run('UPDATE item_purchases SET price_checked = ?, updated_at = ? WHERE id = ?', [checked ? 1 : 0, now, id])).changes > 0;
    },
    async purchaseDays() {
      const rows = await db.getAll<AmountColumns & { item_id: string; bought_on: string }>(`SELECT item_id, bought_on, amount_base, unit FROM ${SHOWN_PURCHASES} ORDER BY bought_on, seq`);
      return rows.map((row) => ({ itemId: row.item_id, boughtOn: row.bought_on, amount: toAmount(row) }));
    },
    async uses() {
      return db.getAll<ItemUse>(`SELECT item_id AS itemId, COUNT(DISTINCT bought_on) AS times, MAX(bought_on) AS lastOn FROM ${SHOWN_PURCHASES} GROUP BY item_id`);
    },
    async lastAmount(itemId) {
      const row = await db.getFirst<AmountColumns>(
        `SELECT amount_base, unit FROM ${SHOWN_PURCHASES} WHERE item_id = ? AND amount_base IS NOT NULL ORDER BY bought_on DESC, created_at DESC, seq DESC LIMIT 1`,
        [itemId],
      );
      return row === null ? null : toAmount(row);
    },

    async receiptLines(receiptId) {
      return db.getAll<ReceiptLineRecord>(
        `SELECT l.id AS lineId, l.receipt_id AS receiptId, COALESCE(r.receipt_date, substr(r.created_at, 1, 10)) AS boughtOn, r.merchant,
                l.name, l.quantity, l.total_minor AS totalMinor, l.discount_minor AS discountMinor, l.item_kind AS itemKind, i.id AS itemId
           FROM receipt_items l
           JOIN receipts r ON r.id = l.receipt_id
           LEFT JOIN item_purchases p ON p.receipt_item_id = l.id
           LEFT JOIN items i ON i.id = p.item_id AND i.deleted_at IS NULL
          WHERE r.deleted_at IS NULL AND l.total_minor > 0 ${receiptId === undefined ? '' : 'AND r.id = ?'}
          ORDER BY boughtOn DESC, r.created_at DESC, r.id, l.line_no`,
        receiptId === undefined ? [] : [receiptId],
      );
    },
    async linePurchase(lineId) {
      return db.getFirst<LinePurchase>(`SELECT ${LINE_PURCHASE} FROM item_purchases p WHERE p.receipt_item_id = ?`, [lineId]);
    },
    async purchasesOnReceipt(receiptId, itemId) {
      return db.getAll<LinePurchase>(
        `SELECT ${LINE_PURCHASE} FROM item_purchases p JOIN receipt_items l ON l.id = p.receipt_item_id WHERE l.receipt_id = ? AND p.item_id = ? ORDER BY l.line_no`,
        [receiptId, itemId],
      );
    },
    async receiptPurchaseIds(receiptId, day) {
      const rows = await db.getAll<{ id: string }>(
        `SELECT p.id FROM item_purchases p JOIN receipt_items l ON l.id = p.receipt_item_id
          WHERE l.receipt_id = ? AND p.source = 'receipt' AND p.bought_on = ? ORDER BY p.rowid`,
        [receiptId, day],
      );
      return rows.map((row) => row.id);
    },
    async setPurchaseDay(id, day, now) {
      await db.run('UPDATE item_purchases SET bought_on = ?, updated_at = ? WHERE id = ?', [day, now, id]);
    },
    async tickNear(itemId, day) {
      return db.getFirst<LinePurchase>(
        `SELECT ${LINE_PURCHASE} FROM item_purchases p
          WHERE p.item_id = ? AND p.source <> 'receipt' AND ${UNJOINED} AND abs(julianday(p.bought_on) - julianday(?)) <= 1
          ORDER BY abs(julianday(p.bought_on) - julianday(?)), p.rowid LIMIT 1`,
        [itemId, day, day],
      );
    },
    async joinLine(purchaseId, line, now) {
      await db.run(
        `UPDATE item_purchases SET receipt_item_id = ?, paid_minor = ?, merchant = ?, merchant_key = ?, price_checked = 0,
                amount_base = COALESCE(?, amount_base), unit = COALESCE(?, unit), updated_at = ? WHERE id = ?`,
        [line.lineId, line.paidMinor, line.merchant, merchantKeyOf(line.merchant), line.amount?.base ?? null, line.amount?.unit ?? null, now, purchaseId],
      );
    },
    async insertLinePurchase(purchase, line, now) {
      await db.run(
        `INSERT INTO item_purchases (id, item_id, bought_on, amount_base, unit, paid_minor, merchant, merchant_key, source, receipt_item_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'receipt', ?, ?, ?)`,
        [purchase.id, purchase.itemId, purchase.boughtOn, line.amount?.base ?? null, line.amount?.unit ?? null, line.paidMinor, line.merchant, merchantKeyOf(line.merchant), line.lineId, now, now],
      );
      await forgetSkips(db, purchase.itemId, purchase.boughtOn);
    },
    async leaveLine(purchaseId, now) {
      await db.run(
        `UPDATE item_purchases SET receipt_item_id = NULL, paid_minor = NULL, merchant = NULL, merchant_key = NULL, price_checked = 0,
                amount_base = (SELECT s.amount_base FROM shopping_items s WHERE s.id = item_purchases.shopping_item_id),
                unit = (SELECT s.unit FROM shopping_items s WHERE s.id = item_purchases.shopping_item_id), updated_at = ? WHERE id = ?`,
        [now, purchaseId],
      );
    },
    async deletePurchase(id) {
      await db.run('DELETE FROM item_purchases WHERE id = ?', [id]);
    },
    async receiptPurchaseNear(itemId, day) {
      return db.getFirst<LinePurchase>(
        `SELECT ${LINE_PURCHASE} FROM item_purchases p JOIN receipt_items l ON l.id = p.receipt_item_id JOIN receipts r ON r.id = l.receipt_id
          WHERE p.item_id = ? AND p.source = 'receipt' AND p.shopping_item_id IS NULL AND r.deleted_at IS NULL
            AND julianday(?) - julianday(p.bought_on) BETWEEN 0 AND 1
          ORDER BY p.bought_on DESC, l.line_no LIMIT 1`,
        [itemId, day],
      );
    },
    async setPurchaseRow(purchaseId, rowId, source, now) {
      await db.run('UPDATE item_purchases SET shopping_item_id = ?, source = ?, updated_at = ? WHERE id = ?', [rowId, source, now, purchaseId]);
    },
    async rowCreatedAt(rowId) {
      return (await db.getFirst<{ created_at: string }>('SELECT created_at FROM shopping_items WHERE id = ?', [rowId]))?.created_at ?? null;
    },

    async receiptNames() {
      const rows = await db.getAll<{ name_key: string; item_id: string | null }>('SELECT name_key, item_id FROM receipt_names');
      return new Map(rows.map((row) => [row.name_key, row.item_id]));
    },
    async setReceiptName(nameKey, itemId, now) {
      await db.run(
        `INSERT INTO receipt_names (name_key, item_id, created_at, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (name_key) DO UPDATE SET item_id = excluded.item_id, updated_at = excluded.updated_at`,
        [nameKey, itemId, now, now],
      );
    },
    async deleteReceiptName(nameKey) {
      await db.run('DELETE FROM receipt_names WHERE name_key = ?', [nameKey]);
    },
  };
}
