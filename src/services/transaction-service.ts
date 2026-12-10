import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { relinkAfterRestore, reopenForDeletedEntry } from '@/services/recurring-service';
import { manualEntryInputSchema } from '@/domain/transaction/manual-entry';
import {
  changesOf,
  lockedFields,
  sameChanges,
  transactionEditInputSchema,
  transactionSnapshotSchema,
  type TransactionChanges,
  type TransactionSnapshot,
} from '@/domain/transaction/transaction-edit';
import type { NewTransaction, TransactionMatch, TransactionType } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

export type TransactionSaveErrorCode =
  | 'INVALID_INPUT'
  | 'CATEGORY_NOT_FOUND'
  /** The transaction does not exist or was deleted. */
  | 'NOT_FOUND'
  /** It changed after the user opened it; reload before trying again. */
  | 'CHANGED_ELSEWHERE'
  /** A field this source does not allow to change (a receipt's total, date or type). */
  | 'LOCKED_FIELD';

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

export type UndoErrorCode =
  /** No such action, or it is not a transaction edit or delete. */
  | 'NOT_FOUND'
  | 'ALREADY_UNDONE'
  /** Something happened to the transaction after this action, so undoing it would lose that change. */
  | 'NOT_LATEST'
  /** The log entry is unreadable or the row no longer matches it. Nothing was changed. */
  | 'CANNOT_UNDO';

/** Messages are for diagnostics and never contain amounts or names. */
export class UndoError extends Error {
  readonly code: UndoErrorCode;

  constructor(code: UndoErrorCode) {
    super(`Action could not be undone: ${code}`);
    this.name = 'UndoError';
    this.code = code;
  }
}

export type UpdateTransactionResult =
  /** `undoId` names the action log entry to pass to `undo`. */
  | { readonly status: 'updated'; readonly undoId: string }
  /** Nothing differed from what is stored, so nothing was written. */
  | { readonly status: 'unchanged' };

export interface DeleteTransactionResult {
  readonly undoId: string;
}

export interface UndoResult {
  readonly transactionId: string;
  /** What was undone. */
  readonly undone: 'update' | 'delete';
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
  /**
   * Validates an edit and writes it with an `update` action log entry in one database transaction.
   * Refused when the row changed since `expectedUpdatedAt`, or when a receipt's locked fields differ.
   */
  update(input: unknown): Promise<UpdateTransactionResult>;
  /**
   * Soft-deletes a live transaction (and its receipt) with a `delete` action log entry.
   * Nothing is removed from the database (SRS §6.3).
   */
  delete(id: string, expectedUpdatedAt: string): Promise<DeleteTransactionResult>;
  /**
   * Restores the state before an edit or delete from its action log entry, if nothing has
   * happened to the transaction since. Writes a `restore` entry and marks the original undone.
   */
  undo(undoId: string): Promise<UndoResult>;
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

    async update(input) {
      const parsed = transactionEditInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new TransactionSaveError(
          'INVALID_INPUT',
          parsed.error.issues.map((issue) => issue.path.join('.')),
        );
      }
      const edit = parsed.data;
      const now = toUtcTimestamp(clock());

      return deps.db.transaction(async (tx): Promise<UpdateTransactionResult> => {
        const transactions = createTransactionRepository(tx);
        const current = await transactions.findSnapshot(edit.id);
        if (!current || current.deletedAt !== null) throw new TransactionSaveError('NOT_FOUND');
        if (current.updatedAt !== edit.expectedUpdatedAt) throw new TransactionSaveError('CHANGED_ELSEWHERE');

        const changes: TransactionChanges = {
          type: edit.type,
          amountMinor: edit.amountMinor,
          categoryId: edit.categoryId,
          merchant: edit.merchant,
          description: edit.description,
          notes: edit.notes,
          transactionDate: edit.transactionDate,
        };
        if (sameChanges(changes, current)) return { status: 'unchanged' };

        const locked = lockedFields(current.source);
        const lockedChanged = [
          locked.has('type') && changes.type !== current.type ? 'type' : null,
          locked.has('amount') && changes.amountMinor !== current.amountMinor ? 'amountMinor' : null,
          locked.has('date') && changes.transactionDate !== current.transactionDate ? 'transactionDate' : null,
        ].filter((field): field is string => field !== null);
        if (lockedChanged.length > 0) throw new TransactionSaveError('LOCKED_FIELD', lockedChanged);

        // A category that was valid when chosen may be kept; a new choice must be live and fit the type.
        if (changes.categoryId !== current.categoryId || changes.type !== current.type) {
          const category = changes.categoryId === null ? null : await createCategoryRepository(tx).findActiveById(changes.categoryId);
          if (!category || (category.type !== 'both' && category.type !== changes.type)) {
            throw new TransactionSaveError('CATEGORY_NOT_FOUND', ['categoryId']);
          }
        }

        await transactions.update(current.id, changes, now);
        const next: TransactionSnapshot = { ...current, ...changes, updatedAt: now };
        const undoId = deps.newId();
        await createActionLogRepository(tx).insert(
          { id: undoId, entityType: 'transaction', entityId: current.id, actionType: 'update', previous: current, next },
          now,
        );
        return { status: 'updated', undoId };
      });
    },

    async delete(id, expectedUpdatedAt) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const transactions = createTransactionRepository(tx);
        const current = await transactions.findSnapshot(id);
        if (!current || current.deletedAt !== null) throw new TransactionSaveError('NOT_FOUND');
        if (current.updatedAt !== expectedUpdatedAt) throw new TransactionSaveError('CHANGED_ELSEWHERE');

        await transactions.setDeleted(id, now, now);
        if (current.receiptId !== null) await createReceiptRepository(tx).setDeleted(current.receiptId, now, now);
        const next: TransactionSnapshot = { ...current, updatedAt: now, deletedAt: now };
        const undoId = deps.newId();
        // The delete is a group so a bill's due date it paid reopens with it (SRS §23.5.15, D-56).
        const groupId = deps.newId();
        await createActionLogRepository(tx).insert(
          { id: undoId, entityType: 'transaction', entityId: id, actionType: 'delete', previous: current, next, groupId },
          now,
        );
        await reopenForDeletedEntry(tx, id, groupId, deps.newId(), now);
        return { undoId };
      });
    },

    async undo(undoId) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx): Promise<UndoResult> => {
        const logs = createActionLogRepository(tx);
        const log = await logs.findById(undoId);
        if (!log || log.entityType !== 'transaction' || (log.actionType !== 'update' && log.actionType !== 'delete')) {
          throw new UndoError('NOT_FOUND');
        }
        if (log.undoneAt !== null) throw new UndoError('ALREADY_UNDONE');
        if ((await logs.latestIdFor('transaction', log.entityId)) !== log.id) throw new UndoError('NOT_LATEST');

        const before = transactionSnapshotSchema.safeParse(log.previous);
        const after = transactionSnapshotSchema.safeParse(log.next);
        if (!before.success || !after.success || before.data.id !== log.entityId) throw new UndoError('CANNOT_UNDO');

        const transactions = createTransactionRepository(tx);
        const current = await transactions.findSnapshot(log.entityId);
        // The row must still be exactly what the action left; otherwise restoring would lose a change.
        if (!current || current.updatedAt !== after.data.updatedAt || current.deletedAt !== after.data.deletedAt) {
          throw new UndoError('CANNOT_UNDO');
        }

        const undone = log.actionType;
        if (undone === 'update') {
          await transactions.update(current.id, changesOf(before.data), now);
        } else {
          await transactions.setDeleted(current.id, null, now);
          if (current.receiptId !== null) await createReceiptRepository(tx).setDeleted(current.receiptId, null, now);
          if (log.groupId !== null) await relinkAfterRestore(tx, log.groupId, current.id, now);
        }
        const restored: TransactionSnapshot = {
          ...current,
          ...(undone === 'update' ? changesOf(before.data) : {}),
          updatedAt: now,
          deletedAt: null,
        };
        await logs.markUndone(log.id, now);
        await logs.insert(
          {
            id: deps.newId(),
            entityType: 'transaction',
            entityId: current.id,
            actionType: 'restore',
            previous: current,
            next: restored,
          },
          now,
        );
        return { transactionId: current.id, undone };
      });
    },
  };
}
