import { LEDGER_CURRENCY } from '@/domain/transaction/transaction';

import type { SqlExecutor } from '../sql-executor';

export interface NewReceipt {
  readonly id: string;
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
}

export function createReceiptRepository(db: SqlExecutor): ReceiptRepository {
  return {
    async exists(id) {
      const row = await db.getFirst<{ id: string }>('SELECT id FROM receipts WHERE id = ?', [id]);
      return row !== null;
    },

    async insert(receipt, now) {
      await db.run(
        `INSERT INTO receipts
           (id, merchant, receipt_date, subtotal_minor, tax_minor, discount_minor, rounding_minor, total_minor,
            currency, image_path, raw_ocr_text, ocr_status, part_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          receipt.id,
          receipt.merchant,
          receipt.receiptDate,
          receipt.subtotalMinor,
          receipt.taxMinor,
          receipt.discountMinor,
          receipt.roundingMinor,
          receipt.totalMinor,
          LEDGER_CURRENCY,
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
          `INSERT INTO receipt_items (id, receipt_id, line_no, name, quantity, unit_price_minor, total_minor, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [item.id, receipt.id, index, item.name, item.quantity, item.unitPriceMinor, item.totalMinor, now],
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
