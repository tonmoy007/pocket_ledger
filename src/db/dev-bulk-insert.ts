import type { NewTransaction } from '@/domain/transaction/transaction';

import { createTransactionRepository } from './repositories/transaction-repository';
import type { SqlExecutor } from './sql-executor';

/**
 * Development builds and tests only: writes many made-up transactions in one database transaction,
 * without action-log entries (they cannot be undone one by one). Used to check Home and the reports
 * against the SRS §3 budget with 20,000 entries.
 */
export async function insertBulkTransactions(db: SqlExecutor, transactions: readonly NewTransaction[], now: string): Promise<void> {
  await db.transaction(async (tx) => {
    const repository = createTransactionRepository(tx);
    for (const transaction of transactions) {
      await repository.insert(transaction, now);
    }
  });
}
