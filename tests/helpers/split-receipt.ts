import type { SqlExecutor } from '@/db/sql-executor';

/**
 * Leaves a scanned entry the way "Split by category" did before D-270 removed it: the entry keeps the
 * first part, each other part is a new entry from the same receipt, and every link names its amount.
 */
export async function splitReceiptEntry(
  db: SqlExecutor,
  entryId: string,
  receiptId: string,
  parts: readonly { readonly id: string; readonly categoryId: string; readonly amountMinor: number }[],
  now = '2026-12-10T06:30:00.000Z',
): Promise<void> {
  const [first, ...rest] = parts;
  if (first === undefined) return;
  await db.run('UPDATE transactions SET amount_minor = ?, category_id = ?, updated_at = ? WHERE id = ?', [first.amountMinor, first.categoryId, now, entryId]);
  await db.run('UPDATE transaction_receipts SET amount_minor = ?, updated_at = ? WHERE transaction_id = ?', [first.amountMinor, now, entryId]);
  for (const part of rest) {
    await db.run(
      `INSERT INTO transactions (id, type, amount_minor, currency, category_id, merchant, merchant_key, transaction_date, source, receipt_id, money_place_id, sphere, created_at, updated_at)
       SELECT ?, type, ?, currency, ?, merchant, merchant_key, transaction_date, source, receipt_id, money_place_id, sphere, ?, ? FROM transactions WHERE id = ?`,
      [part.id, part.amountMinor, part.categoryId, now, now, entryId],
    );
    await db.run('INSERT INTO transaction_receipts (id, transaction_id, receipt_id, amount_minor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
      `link-${part.id}`,
      part.id,
      receiptId,
      part.amountMinor,
      now,
      now,
    ]);
  }
}
