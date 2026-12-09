import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { Category } from '@/domain/category/category';
import { rankCategories, USAGE_WINDOW_DAYS } from '@/domain/category/category-ranking';
import { fitsType } from '@/domain/category/category';
import { addDays, toLocalDate } from '@/domain/date/local-date';
import {
  PAGE_SIZE,
  toQuery,
  transactionCursorSchema,
  type TransactionCursor,
  type TransactionFilter,
  type TransactionPage,
  type TransactionSummary,
} from '@/domain/transaction/transaction-query';
import type { TransactionDetail, TransactionListItem, TransactionType } from '@/domain/transaction/transaction';
import { systemClock, type Clock } from '@/utils/clock';

/** Read access to the ledger for screens. Writes go through the feature services. */
export interface LedgerService {
  listRecentTransactions(limit: number): Promise<TransactionListItem[]>;
  /** One page of the transaction list for a filter. Pass the previous page's cursor to continue. */
  listTransactions(filter: TransactionFilter, cursor: TransactionCursor | null): Promise<TransactionPage>;
  /** Count and totals of everything the filter matches, not only the loaded pages. */
  summarizeTransactions(filter: TransactionFilter): Promise<TransactionSummary>;
  /** One live transaction with its receipt lines. Null when it does not exist or was deleted. */
  getTransaction(id: string): Promise<TransactionDetail | null>;
  /** Categories an expense can be filed under. */
  listExpenseCategories(): Promise<Category[]>;
  /** Every category that is not deleted, income and expense alike. */
  listCategories(): Promise<Category[]>;
  /**
   * Live categories that fit `type`, best first for the picker: pinned, then most used in the
   * last 90 days (future-dated entries left out), then the user's order.
   */
  rankCategories(type: TransactionType): Promise<Category[]>;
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
    async getTransaction(id) {
      const transaction = await createTransactionRepository(db).findDetail(id);
      if (transaction === null) return null;
      const receipt = transaction.receiptId === null ? null : await createReceiptRepository(db).findDetail(transaction.receiptId);
      return { ...transaction, receipt };
    },
    listCategories: () => createCategoryRepository(db).listActive(),
    async rankCategories(type) {
      const repository = createCategoryRepository(db);
      const to = today();
      const [categories, usage] = await Promise.all([repository.listActive(), repository.usage(type, addDays(to, -USAGE_WINDOW_DAYS), to)]);
      return rankCategories(
        categories.filter((category) => fitsType(category.type, type)),
        usage,
        to,
      );
    },
    async listExpenseCategories() {
      const categories = await createCategoryRepository(db).listActive();
      return categories.filter((category) => category.type !== 'income');
    },
  };
}
