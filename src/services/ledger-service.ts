import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { Category } from '@/domain/category/category';
import type { TransactionListItem } from '@/domain/transaction/transaction';

/** Read access to the ledger for screens. Writes go through the feature services. */
export interface LedgerService {
  listRecentTransactions(limit: number): Promise<TransactionListItem[]>;
  /** Categories an expense can be filed under. */
  listExpenseCategories(): Promise<Category[]>;
}

export function createLedgerService(db: SqlExecutor): LedgerService {
  return {
    listRecentTransactions: (limit) => createTransactionRepository(db).listRecent(limit),
    async listExpenseCategories() {
      const categories = await createCategoryRepository(db).listActive();
      return categories.filter((category) => category.type !== 'income');
    },
  };
}
