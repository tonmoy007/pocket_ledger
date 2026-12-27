import type { SqlExecutor } from '@/db/sql-executor';

/** Receipts with mixed categories, written straight to the tables, for the tests of D-270. */
export const STAMP = '2026-12-01T00:00:00.000Z';
export const MAIN = 'cat_groceries';
export const CATEGORIES = [MAIN, 'cat_household', 'cat_personal_care', 'cat_food'] as const;

export interface Line {
  readonly total: number;
  readonly category: string | null;
  readonly band: 'sure' | 'unsure' | null;
}

export interface Receipt {
  readonly total: number;
  readonly tax: number | null;
  readonly discount: number | null;
  readonly rounding: number | null;
  readonly lines: readonly Line[];
}

/** A small fixed-seed generator, so a failure can be run again. */
export function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * below);
  };
}

export function randomReceipt(pick: (below: number) => number): Receipt {
  const step = pick(3) === 0 ? 100 : 1;
  const lines: Line[] = Array.from({ length: 1 + pick(8) }, () => ({
    total: step * (pick(12) === 0 ? -(1 + pick(300)) : pick(20) === 0 ? 0 : 1 + pick(pick(2) === 0 ? 900 : 90_000)),
    category: pick(6) === 0 ? null : (CATEGORIES[pick(CATEGORIES.length)] ?? null),
    band: pick(5) === 0 ? 'unsure' : pick(2) === 0 ? 'sure' : null,
  }));
  const sum = lines.reduce((total, line) => total + line.total, 0);
  const discount = pick(3) === 0 ? step * pick(5_000) : null;
  const tax = pick(3) === 0 ? step * pick(3_000) : null;
  const rounding = pick(4) === 0 ? pick(100) - 50 : null;
  const unread = pick(4) === 0 ? step * pick(20_000) : 0;
  const total = sum - (discount ?? 0) + (pick(2) === 0 ? (tax ?? 0) : 0) + (rounding ?? 0) + unread;
  return { total: Math.max(total, 0), tax, discount, rounding, lines };
}

export async function insertEntry(db: SqlExecutor, id: string, amount: number, category: string = MAIN): Promise<void> {
  await db.run(
    `INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, created_at, updated_at)
     VALUES (?, 'expense', ?, ?, '2026-12-05', 'manual', ?, ?)`,
    [id, amount, category, STAMP, STAMP],
  );
}

export async function insertReceipt(db: SqlExecutor, id: string, receipt: Receipt): Promise<void> {
  await db.run(
    `INSERT INTO receipts (id, tax_minor, discount_minor, rounding_minor, total_minor, ocr_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'completed', ?, ?)`,
    [id, receipt.tax, receipt.discount, receipt.rounding, receipt.total, STAMP, STAMP],
  );
  for (const [index, line] of receipt.lines.entries()) {
    await db.run(
      `INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, category_id, category_band, created_at) VALUES (?, ?, ?, 'x', ?, ?, ?, ?)`,
      [`${id}-${index}`, id, index, line.total, line.category, line.band, STAMP],
    );
  }
}

export const insertLink = (db: SqlExecutor, id: string, entryId: string, receiptId: string, amount: number | null = null) =>
  db.run('INSERT INTO transaction_receipts (id, transaction_id, receipt_id, amount_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
    id,
    entryId,
    receiptId,
    amount,
    STAMP,
    STAMP,
  ]);
