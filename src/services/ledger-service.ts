import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { Category } from '@/domain/category/category';
import { toLocalDate } from '@/domain/date/local-date';
import {
  PAGE_SIZE,
  toQuery,
  transactionCursorSchema,
  type TransactionCursor,
  type TransactionFilter,
  type TransactionPage,
  type TransactionSummary,
} from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';
import { systemClock, type Clock } from '@/utils/clock';

/** Read access to the ledger for screens. Writes go through the feature services. */
export interface LedgerService {
  listRecentTransactions(limit: number): Promise<TransactionListItem[]>;
  /** One page of the transaction list for a filter. Pass the previous page's cursor to continue. */
  listTransactions(filter: TransactionFilter, cursor: TransactionCursor | null): Promise<TransactionPage>;
  /** Count and totals of everything the filter matches, not only the loaded pages. */
  summarizeTransactions(filter: TransactionFilter): Promise<TransactionSummary>;
  /** Categories an expense can be filed under. */
  listExpenseCategories(): Promise<Category[]>;
  /** Every category that is not deleted, income and expense alike. */
  listCategories(): Promise<Category[]>;
}

export function createLedgerService(db: SqlExecutor, clock: Clock = systemClock): LedgerService {
  const today = () => toLocalDate(clock());

  return {
    listRecentTransactions: (limit) => createTransactionRepository(db).listRecent(limit),
    async listTransactions(filter, cursor) {
      const query = toQuery(filter, today());
      const after = cursor === null ? null : transactionCursorSchema.parse(cursor);
      return createTransactionRepository(db).listPage(query, after, PAGE_SIZE);
    },
    async summarizeTransactions(filter) {
      return createTransactionRepository(db).summarize(toQuery(filter, today()));
    },
    listCategories: () => createCategoryRepository(db).listActive(),
    async listExpenseCategories() {
      const categories = await createCategoryRepository(db).listActive();
      return categories.filter((category) => category.type !== 'income');
    },
  };
}
