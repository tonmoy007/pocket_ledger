import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { manualEntryInputSchema } from '@/domain/transaction/manual-entry';
import type { NewTransaction, TransactionMatch, TransactionType } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

export type TransactionSaveErrorCode = 'INVALID_INPUT' | 'CATEGORY_NOT_FOUND';

/** Messages are for diagnostics and never contain amounts or names. */
export class TransactionSaveError extends Error {
  readonly code: TransactionSaveErrorCode;
  /** Paths of the invalid fields, for `INVALID_INPUT`. */
  readonly fields: readonly string[];

  constructor(code: TransactionSaveErrorCode, fields: readonly string[] = []) {
    super(`Transaction could not be saved: ${code}`);
    this.name = 'TransactionSaveError';
    this.code = code;
    this.fields = fields;
  }
}

export interface AddTransactionResult {
  /** `already_saved`: this id was saved earlier, so nothing was written again. */
  readonly status: 'saved' | 'already_saved';
  readonly transactionId: string;
}

export interface TransactionService {
  /** Live entries with the same date, amount and type, whatever their source. */
  findPossibleDuplicates(transactionDate: string, amountMinor: number, type: TransactionType): Promise<TransactionMatch[]>;
  /** Validates a manual entry and writes it with its action log entry in one database transaction. */
  addManual(input: unknown): Promise<AddTransactionResult>;
}

export interface TransactionServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

export function createTransactionService(deps: TransactionServiceDeps): TransactionService {
  const clock = deps.clock ?? systemClock;

  return {
    findPossibleDuplicates(transactionDate, amountMinor, type) {
      return createTransactionRepository(deps.db).findByDateAndAmount(transactionDate, amountMinor, type);
    },

    async addManual(input) {
      const parsed = manualEntryInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new TransactionSaveError(
          'INVALID_INPUT',
          parsed.error.issues.map((issue) => issue.path.join('.')),
        );
      }
      const entry = parsed.data;
      const now = toUtcTimestamp(clock());

      const status = await deps.db.transaction(async (tx) => {
        const transactions = createTransactionRepository(tx);
        if (await transactions.exists(entry.id)) return 'already_saved' as const;

        const category = await createCategoryRepository(tx).findActiveById(entry.categoryId);
        if (!category || (category.type !== 'both' && category.type !== entry.type)) {
          throw new TransactionSaveError('CATEGORY_NOT_FOUND', ['categoryId']);
        }

        const transaction: NewTransaction = {
          id: entry.id,
          type: entry.type,
          amountMinor: entry.amountMinor,
          categoryId: entry.categoryId,
          merchant: entry.merchant,
          description: entry.description,
          notes: entry.notes,
          transactionDate: entry.transactionDate,
          source: 'manual',
          receiptId: null,
        };
        await transactions.insert(transaction, now);
        await createActionLogRepository(tx).insert(
          {
            id: deps.newId(),
            entityType: 'transaction',
            entityId: transaction.id,
            actionType: 'create',
            previous: null,
            next: transaction,
          },
          now,
        );
        return 'saved' as const;
      });

      return { status, transactionId: entry.id };
    },
  };
}
