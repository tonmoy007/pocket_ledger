import { CATEGORY_SOURCES, type CategorySource } from '@/domain/lines/detector';
import { isItemKind, type ItemKind } from '@/domain/lines/item-kinds';
import type { ReceiptStateSnapshot } from '@/domain/receipt-link/link-snapshot';
import type { ReceiptDetail, ReceiptSourceBox } from '@/domain/transaction/transaction';

import type { SqlExecutor } from '../sql-executor';

import { LEDGER_CURRENCY_SQL } from './ledger-currency';

export interface NewReceipt {
  readonly id: string;
  /** A list of items typed by hand, not a receipt (D-271). */
  readonly typed?: boolean;
  readonly merchant: string | null;
  readonly receiptDate: string;
  readonly subtotalMinor: number | null;
  readonly taxMinor: number | null;
  readonly discountMinor: number | null;
  readonly roundingMinor: number | null;
  readonly totalMinor: number;
  readonly rawOcrText: string | null;
  readonly ocrStatus: 'completed' | 'failed';
  /** Number of photos the receipt was read from, whether or not they were kept. */
  readonly partCount: number;
  readonly items: readonly NewReceiptItem[];
  /** Kept photos, in capture order. Paths are relative to the app's document directory. */
  readonly images: readonly NewReceiptImage[];
}

export interface NewReceiptItem {
  readonly id: string;
  readonly name: string;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  readonly totalMinor: number;
  readonly discountMinor?: number | null;
  /** Photo the line was read from, 1 = top (D-100). */
  readonly sourcePart?: number | null;
  readonly sourceBox?: ReceiptSourceBox | null;
  /** Line category and how it was found (D-105, D-106); absent on lines typed before migration 010. */
  readonly categoryId?: string | null;
  readonly itemKind?: string | null;
  readonly categorySource?: string | null;
  readonly categoryBand?: string | null;
}

export interface NewReceiptImage {
  readonly id: string;
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

export interface ReceiptRepository {
  exists(id: string): Promise<boolean>;
  /** Writes the receipt, its item lines and its images. Call inside a transaction. */
  insert(receipt: NewReceipt, now: string): Promise<void>;
  /** The receipt's figures and item lines in printed order, deleted or not. Null when missing. */
  findDetail(id: string): Promise<ReceiptDetail | null>;
  /** A line of a live receipt. */
  findLine(lineId: string): Promise<{ readonly id: string; readonly name: string; readonly itemKind: ItemKind | null } | null>;
  /** Files a line under a category the user picked. */
  setLineCategory(lineId: string, categoryId: string): Promise<void>;
  /** Lines under `categoryId` on the receipts only this entry holds. */
  linesOfEntry(transactionId: string, categoryId: string): Promise<string[]>;
  /** Every line under a category, on deleted receipts too. */
  linesInCategory(categoryId: string): Promise<string[]>;
  /** Files the given lines under `to`, only where they are still under `from`. */
  moveLines(lineIds: readonly string[], from: string, to: string): Promise<void>;
  /** Writes the date the user corrected on the receipt's entry (D-269). */
  setDate(id: string, receiptDate: string, now: string): Promise<void>;
  /** Soft-deletes (`deletedAt` set) or restores (`null`) a receipt. */
  setDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
  /** Lines of every live receipt and typed list that cost something, newest first, at most `limit`. */
  boughtLines(limit: number): Promise<BoughtLine[]>;
  /** Total, date and delete state of any receipt. Null when missing. */
  findFacts(id: string): Promise<ReceiptFacts | null>;
}

/** A line bought earlier, for suggestions while typing (D-273). */
export interface BoughtLine {
  readonly name: string;
  readonly quantity: number | null;
  readonly totalMinor: number;
  /** Null when it has none of its own, or one still to check. */
  readonly categoryId: string | null;
  readonly itemKind: ItemKind | null;
  readonly categorySource: CategorySource | null;
  /** For a typed item without a category of its own: the category of its entry. */
  readonly entryCategoryId: string | null;
  readonly boughtOn: string;
  readonly merchant: string | null;
  /** The receipt or typed list it is on. */
  readonly basketId: string;
  /** The item it was matched to, if any. */
  readonly itemId: string | null;
}

export interface ReceiptFacts extends ReceiptStateSnapshot {
  readonly typed: boolean;
  readonly totalMinor: number | null;
  readonly receiptDate: string | null;
  readonly merchant: string | null;
}

interface ReceiptDetailRow {
  id: string;
  typed: number;
  merchant: string | null;
  receipt_date: string | null;
  created_at: string;
  deleted_at: string | null;
  subtotal_minor: number | null;
  tax_minor: number | null;
  discount_minor: number | null;
  rounding_minor: number | null;
  total_minor: number | null;
  part_count: number;
}

interface ReceiptLineRow {
  id: string;
  name: string;
  discount_minor: number | null;
  category_id: string | null;
  category_band: 'sure' | 'unsure' | null;
  category_source: string | null;
  item_kind: string | null;
  source_part: number | null;
  source_box: string | null;
  quantity: number | null;
  unit_price_minor: number | null;
  total_minor: number;
}

export function createReceiptRepository(db: SqlExecutor): ReceiptRepository {
  return {
    async exists(id) {
      const row = await db.getFirst<{ id: string }>('SELECT id FROM receipts WHERE id = ?', [id]);
      return row !== null;
    },

    async findDetail(id) {
      const row = await db.getFirst<ReceiptDetailRow>(
        `SELECT id, typed, merchant, receipt_date, subtotal_minor, tax_minor, discount_minor, rounding_minor, total_minor,
                part_count, created_at, deleted_at
           FROM receipts WHERE id = ?`,
        [id],
      );
      if (row === null) return null;
      const lines = await db.getAll<ReceiptLineRow>(
        `SELECT id, name, quantity, unit_price_minor, total_minor, discount_minor, category_id, category_band, category_source, item_kind, source_part, source_box
           FROM receipt_items WHERE receipt_id = ? ORDER BY line_no`,
        [id],
      );
      const photos = await db.getAll<{ part_no: number; path: string; width: number; height: number }>(
        'SELECT part_no, path, width, height FROM receipt_images WHERE receipt_id = ? ORDER BY part_no',
        [id],
      );
      return {
        id: row.id,
        typed: row.typed === 1,
        merchant: row.merchant,
        receiptDate: row.receipt_date,
        subtotalMinor: row.subtotal_minor,
        taxMinor: row.tax_minor,
        discountMinor: row.discount_minor,
        roundingMinor: row.rounding_minor,
        totalMinor: row.total_minor,
        partCount: row.part_count,
        items: lines.map((line) => ({
          id: line.id,
          name: line.name,
          quantity: line.quantity,
          unitPriceMinor: line.unit_price_minor,
          totalMinor: line.total_minor,
          discountMinor: line.discount_minor,
          categoryId: line.category_id,
          categoryBand: line.category_band,
          categorySource: toSource(line.category_source),
          itemKind: toKind(line.item_kind),
          sourcePart: line.source_part,
          sourceBox: parseBox(line.source_box),
        })),
        photos: photos.map((photo) => ({ partNo: photo.part_no, path: photo.path, width: photo.width, height: photo.height })),
        createdAt: row.created_at,
        deletedAt: row.deleted_at,
      };
    },

    async findLine(lineId) {
      const row = await db.getFirst<{ id: string; name: string; item_kind: string | null }>(
        `SELECT i.id, i.name, i.item_kind FROM receipt_items i JOIN receipts r ON r.id = i.receipt_id
          WHERE i.id = ? AND r.deleted_at IS NULL`,
        [lineId],
      );
      return row === null ? null : { id: row.id, name: row.name, itemKind: toKind(row.item_kind) };
    },

    async setLineCategory(lineId, categoryId) {
      await db.run("UPDATE receipt_items SET category_id = ?, category_source = 'user', category_band = 'sure' WHERE id = ?", [categoryId, lineId]);
    },

    async linesOfEntry(transactionId, categoryId) {
      const rows = await db.getAll<{ id: string }>(
        `SELECT i.id FROM transaction_receipts l JOIN receipt_items i ON i.receipt_id = l.receipt_id
          WHERE l.transaction_id = ? AND l.deleted_at IS NULL AND i.category_id = ?
            AND NOT EXISTS (SELECT 1 FROM transaction_receipts o
                             WHERE o.receipt_id = l.receipt_id AND o.transaction_id <> l.transaction_id AND o.deleted_at IS NULL)
          ORDER BY i.rowid`,
        [transactionId, categoryId],
      );
      return rows.map((row) => row.id);
    },

    async linesInCategory(categoryId) {
      return (await db.getAll<{ id: string }>('SELECT id FROM receipt_items WHERE category_id = ? ORDER BY rowid', [categoryId])).map((row) => row.id);
    },

    async moveLines(lineIds, from, to) {
      if (lineIds.length === 0) return;
      await db.run('UPDATE receipt_items SET category_id = ? WHERE category_id = ? AND id IN (SELECT value FROM json_each(?))', [
        to,
        from,
        JSON.stringify(lineIds),
      ]);
    },

    async boughtLines(limit) {
      const rows = await db.getAll<{
        name: string;
        quantity: number | null;
        total_minor: number;
        category_id: string | null;
        item_kind: string | null;
        category_source: string | null;
        entry_category_id: string | null;
        bought_on: string;
        merchant: string | null;
        receipt_id: string;
        item_id: string | null;
      }>(
        `SELECT i.name, i.quantity, i.total_minor, CASE WHEN i.category_band IS 'unsure' THEN NULL ELSE i.category_id END AS category_id,
                i.item_kind, COALESCE(r.receipt_date, substr(r.created_at, 1, 10)) AS bought_on, r.merchant,
                i.category_source, i.receipt_id, p.item_id,
                CASE WHEN r.typed = 1 AND i.category_id IS NULL THEN
                  (SELECT t.category_id FROM transaction_receipts x JOIN transactions t ON t.id = x.transaction_id
                    WHERE x.receipt_id = r.id AND x.deleted_at IS NULL AND t.deleted_at IS NULL) END AS entry_category_id
           FROM receipt_items i JOIN receipts r ON r.id = i.receipt_id
           LEFT JOIN item_purchases p ON p.receipt_item_id = i.id
          WHERE r.deleted_at IS NULL AND i.total_minor > 0
          ORDER BY bought_on DESC, r.created_at DESC, r.id, i.line_no
          LIMIT ?`,
        [limit],
      );
      return rows.map((row) => ({
        name: row.name,
        quantity: row.quantity,
        totalMinor: row.total_minor,
        categoryId: row.category_id,
        itemKind: toKind(row.item_kind),
        categorySource: toSource(row.category_source),
        entryCategoryId: row.entry_category_id,
        boughtOn: row.bought_on,
        merchant: row.merchant,
        basketId: row.receipt_id,
        itemId: row.item_id,
      }));
    },

    async findFacts(id) {
      const row = await db.getFirst<{
        id: string;
        typed: number;
        total_minor: number | null;
        receipt_date: string | null;
        merchant: string | null;
        updated_at: string;
        deleted_at: string | null;
      }>('SELECT id, typed, total_minor, receipt_date, merchant, updated_at, deleted_at FROM receipts WHERE id = ?', [id]);
      return row === null
        ? null
        : {
            id: row.id,
            typed: row.typed === 1,
            totalMinor: row.total_minor,
            receiptDate: row.receipt_date,
            merchant: row.merchant,
            updatedAt: row.updated_at,
            deletedAt: row.deleted_at,
          };
    },

    async setDate(id, receiptDate, now) {
      await db.run('UPDATE receipts SET receipt_date = ?, updated_at = ? WHERE id = ?', [receiptDate, now, id]);
    },

    async setDeleted(id, deletedAt, now) {
      await db.run('UPDATE receipts SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async insert(receipt, now) {
      await db.run(
        `INSERT INTO receipts
           (id, typed, merchant, receipt_date, subtotal_minor, tax_minor, discount_minor, rounding_minor, total_minor,
            currency, image_path, raw_ocr_text, ocr_status, part_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${LEDGER_CURRENCY_SQL}, ?, ?, ?, ?, ?, ?)`,
        [
          receipt.id,
          receipt.typed === true ? 1 : 0,
          receipt.merchant,
          receipt.receiptDate,
          receipt.subtotalMinor,
          receipt.taxMinor,
          receipt.discountMinor,
          receipt.roundingMinor,
          receipt.totalMinor,
          receipt.images[0]?.path ?? null,
          receipt.rawOcrText,
          receipt.ocrStatus,
          receipt.partCount,
          now,
          now,
        ],
      );
      for (const [index, item] of receipt.items.entries()) {
        await db.run(
          `INSERT INTO receipt_items
             (id, receipt_id, line_no, name, quantity, unit_price_minor, total_minor, discount_minor, source_part, source_box,
              category_id, item_kind, category_source, category_band, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            receipt.id,
            index,
            item.name,
            item.quantity,
            item.unitPriceMinor,
            item.totalMinor,
            item.discountMinor ?? null,
            item.sourcePart ?? null,
            item.sourceBox ? JSON.stringify(item.sourceBox) : null,
            item.categoryId ?? null,
            item.itemKind ?? null,
            item.categorySource ?? null,
            item.categoryBand ?? null,
            now,
          ],
        );
      }
      for (const [index, image] of receipt.images.entries()) {
        await db.run(
          `INSERT INTO receipt_images (id, receipt_id, part_no, path, width, height, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [image.id, receipt.id, index + 1, image.path, image.width, image.height, now],
        );
      }
    },
  };
}

function toKind(value: string | null): ItemKind | null {
  return value !== null && isItemKind(value) ? value : null;
}

function toSource(value: string | null): CategorySource | null {
  return CATEGORY_SOURCES.find((source) => source === value) ?? null;
}

/** A stored box is shown only when it is four fractions in order; anything else is ignored. */
function parseBox(text: string | null): ReceiptSourceBox | null {
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as Partial<Record<keyof ReceiptSourceBox, unknown>>;
    const { left, top, right, bottom } = value;
    const inRange = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n <= 1;
    if (!inRange(left) || !inRange(top) || !inRange(right) || !inRange(bottom) || left >= right || top >= bottom) return null;
    return { left, top, right, bottom };
  } catch {
    return null;
  }
}
