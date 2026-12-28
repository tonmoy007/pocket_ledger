import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createHabitRepository } from '@/db/repositories/habit-repository';
import { createLoopRepository } from '@/db/repositories/loop-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { createWalletRepository } from '@/db/repositories/wallet-repository';
import { normalizeCategoryName } from '@/domain/category/category';
import { createReceiptLinkRepository } from '@/db/repositories/receipt-link-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { coveredByLinks, deleteLinksOfEntry, lowerLinksTo, moveReceiptDate, restoreLinkAmounts, restoreLinksOfGroup, restoreReceiptDate } from '@/services/receipt-link-service';
import { coveredByItems, findTypedList, insertTypedList, removeListsOfGroup, removeTypedList, unusableCategory } from '@/services/entry-items-service';
import { moveLinesWithEntry, restoreMovedLines } from '@/services/entry-category-service';
import { relinkAfterRestore, reopenForDeletedEntry } from '@/services/recurring-service';
import { sameItems } from '@/domain/transaction/entry-items';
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
import { canTakeReceipt } from '@/domain/receipt-link/link-rules';
import type { NewTransaction, TransactionMatch, TransactionType } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

export type TransactionSaveErrorCode =
  | 'INVALID_INPUT'
  | 'CATEGORY_NOT_FOUND'
  /** The transaction does not exist or was deleted. */
  | 'NOT_FOUND'
  /** It changed after the user opened it; reload before trying again. */
  | 'CHANGED_ELSEWHERE'
  /** The chosen wallet was removed meanwhile (D-262). */
  | 'WALLET_NOT_FOUND'
  /** A field this source does not allow to change (a receipt's total or type). */
  | 'LOCKED_FIELD'
  /**
   * The new amount is below what the entry's receipts cover. Ask, then save again with
   * `lowerReceiptLinks: true` to lower the link amounts in the same action (D-98).
   */
  | 'BELOW_RECEIPTS';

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
  /** `undoId` names the action log entry to pass to `undo`; `itemListId` the item list written, if one was. */
  | { readonly status: 'updated'; readonly undoId: string; readonly itemListId: string | null }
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
  /** The list its typed items were saved in (D-271), for matching them to items. */
  readonly itemListId: string | null;
}

export interface TransactionService {
  /** Live entries with the same date, amount and type, whatever their source. */
  findPossibleDuplicates(transactionDate: string, amountMinor: number, type: TransactionType): Promise<TransactionMatch[]>;
  /** A live entry saved earlier from the same pasted message (SRS §23.5.12), by its reference hash. */
  findPasted(externalRefHash: string): Promise<{ readonly id: string; readonly date: string } | null>;
  /** Validates a manual entry and writes it with its action log entry in one database transaction. */
  addManual(input: unknown): Promise<AddTransactionResult>;
  /**
   * Validates an edit and writes it with an `update` action log entry in one database transaction.
   * Refused when the row changed since `expectedUpdatedAt`, or when a receipt's locked fields differ.
   * `options.lowerReceiptLinks` lowers link amounts above a lowered amount in the same action (D-98).
   */
  update(input: unknown, options?: { readonly lowerReceiptLinks?: boolean }): Promise<UpdateTransactionResult>;
  /**
   * Soft-deletes a live transaction with a `delete` action log entry, and its receipt links; a
   * receipt goes too when this was its last entry (D-97).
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

    async findPasted(externalRefHash) {
      if (!/^[0-9a-f]{64}$/.test(externalRefHash)) return null;
      return createLoopRepository(deps.db).findByExternalRef(externalRefHash);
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

      const items = entry.items ?? [];

      return deps.db.transaction(async (tx): Promise<AddTransactionResult> => {
        const transactions = createTransactionRepository(tx);
        if (await transactions.exists(entry.id)) return { status: 'already_saved', transactionId: entry.id, itemListId: null };

        const category = await createCategoryRepository(tx).findActiveById(entry.categoryId);
        if (!category || (category.type !== 'both' && category.type !== entry.type)) {
          throw new TransactionSaveError('CATEGORY_NOT_FOUND', ['categoryId']);
        }
        if (entry.moneyPlaceId != null && !(await createWalletRepository(tx).isActive(entry.moneyPlaceId))) {
          throw new TransactionSaveError('WALLET_NOT_FOUND', ['moneyPlaceId']);
        }
        if ((await unusableCategory(tx, items, [])) !== null) throw new TransactionSaveError('CATEGORY_NOT_FOUND', ['items']);

        const transaction: NewTransaction = {
          id: entry.id,
          type: entry.type,
          amountMinor: entry.amountMinor,
          categoryId: entry.categoryId,
          merchant: entry.merchant,
          description: entry.description,
          notes: entry.notes,
          transactionDate: entry.transactionDate,
          source: entry.pasted === true ? 'paste' : 'manual',
          receiptId: null,
          sphere: entry.sphere ?? 'household',
          externalRefHash: entry.externalRefHash ?? null,
          moneyPlaceId: entry.moneyPlaceId ?? null,
        };
        await transactions.insert(transaction, now);
        // One action with its item list, and with the payable of a shop-credit purchase.
        const groupId = entry.shopCredit === true || items.length > 0 ? deps.newId() : undefined;
        await createActionLogRepository(tx).insert(
          {
            id: deps.newId(),
            entityType: 'transaction',
            entityId: transaction.id,
            actionType: 'create',
            previous: null,
            next: transaction,
            ...(groupId === undefined ? {} : { groupId }),
          },
          now,
        );
        const itemListId =
          groupId === undefined || items.length === 0
            ? null
            : await insertTypedList(
                tx,
                { entryId: entry.id, amountMinor: entry.amountMinor, date: entry.transactionDate, merchant: entry.merchant },
                items,
                groupId,
                deps.newId,
                now,
              );
        if (groupId !== undefined && entry.shopCredit === true && entry.merchant !== null) {
          const habit = createHabitRepository(tx);
          const name = normalizeCategoryName(entry.merchant);
          const key = name.toLocaleLowerCase('en');
          const found = await habit.findPartyByKey(key);
          let partyId = found?.id ?? null;
          if (partyId === null) {
            partyId = deps.newId();
            await habit.insertParty({ id: partyId, name: name.slice(0, 60), nameKey: key, kind: 'shop' }, now);
          }
          const iouId = deps.newId();
          await habit.insertIou(
            { id: iouId, partyId, kind: 'shop_credit', amountMinor: entry.amountMinor, date: entry.transactionDate, checkId: null, transactionId: transaction.id },
            now,
          );
          await createActionLogRepository(tx).insert(
            { id: deps.newId(), entityType: 'iou_entry', entityId: iouId, actionType: 'create', previous: null, next: { id: iouId }, groupId },
            now,
          );
        }
        return { status: 'saved', transactionId: entry.id, itemListId };
      });
    },

    async update(input, options) {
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
          ...(edit.sphere === undefined ? {} : { sphere: edit.sphere }),
          ...(edit.moneyPlaceId === undefined ? {} : { moneyPlaceId: edit.moneyPlaceId }),
        };
        // D-271: a typed list says what this entry bought, so it takes the entry's new date, shop and category too.
        const list = await findTypedList(tx, current.id);
        const items =
          changes.type === 'income'
            ? []
            : (edit.items ??
              list?.items.map((item) => (item.categoryId !== null && item.categoryId === current.categoryId ? { ...item, categoryId: changes.categoryId } : item)) ??
              []);
        const newList =
          list === null
            ? items.length > 0
            : !sameItems(items, list.items) ||
              list.list.receiptDate !== changes.transactionDate ||
              list.list.merchant !== changes.merchant ||
              list.amountMinor !== coveredByItems(items, changes.amountMinor);
        if (sameChanges(changes, current) && !newList) return { status: 'unchanged' };
        if (newList && items.length > 0) {
          const receipts = (await createReceiptLinkRepository(tx).listForTransaction(current.id)).filter((link) => link.id !== list?.linkId);
          // Its receipts already say what was bought.
          if (receipts.length > 0 || !canTakeReceipt(current)) throw new TransactionSaveError('INVALID_INPUT', ['items']);
          if ((await unusableCategory(tx, items, list?.items ?? [])) !== null) throw new TransactionSaveError('CATEGORY_NOT_FOUND', ['items']);
        }

        const locked = lockedFields(current.source);
        const lockedChanged = [
          locked.has('type') && changes.type !== current.type ? 'type' : null,
          locked.has('amount') && changes.amountMinor !== current.amountMinor ? 'amountMinor' : null,
        ].filter((field): field is string => field !== null);
        if (lockedChanged.length > 0) throw new TransactionSaveError('LOCKED_FIELD', lockedChanged);

        // A category that was valid when chosen may be kept; a new choice must be live and fit the type.
        if (changes.categoryId !== current.categoryId || changes.type !== current.type) {
          const category = changes.categoryId === null ? null : await createCategoryRepository(tx).findActiveById(changes.categoryId);
          if (!category || (category.type !== 'both' && category.type !== changes.type)) {
            throw new TransactionSaveError('CATEGORY_NOT_FOUND', ['categoryId']);
          }
        }

        // A removed wallet may stay on an entry that already names it; a new choice must be in use.
        if (changes.moneyPlaceId != null && changes.moneyPlaceId !== (current.moneyPlaceId ?? null)) {
          if (current.source === 'reconcile' || (await createLoopRepository(tx).iousOfTransaction(current.id)).length > 0) {
            throw new TransactionSaveError('LOCKED_FIELD', ['moneyPlaceId']);
          }
          if (!(await createWalletRepository(tx).isActive(changes.moneyPlaceId))) throw new TransactionSaveError('WALLET_NOT_FOUND', ['moneyPlaceId']);
        }

        // D-98: lowering the amount below what the receipts cover lowers the links, after asking.
        let groupId: string | undefined;
        if (list === null && changes.amountMinor < current.amountMinor) {
          const covered = await coveredByLinks(tx, current.id);
          if (covered > changes.amountMinor && covered <= current.amountMinor) {
            if (options?.lowerReceiptLinks !== true) throw new TransactionSaveError('BELOW_RECEIPTS', ['amountMinor']);
            groupId = deps.newId();
            if (!(await lowerLinksTo(tx, current.id, changes.amountMinor, groupId, deps.newId, now))) {
              throw new TransactionSaveError('BELOW_RECEIPTS', ['amountMinor']);
            }
          }
        }

        // D-269: a corrected date also corrects the receipt it was scanned from.
        if (current.receiptId !== null && changes.transactionDate !== current.transactionDate) {
          groupId ??= deps.newId();
          await moveReceiptDate(tx, current.receiptId, current.id, current.transactionDate, changes.transactionDate, groupId, deps.newId(), now);
        }

        // D-270: the receipt lines filed under the entry's old category follow it to the new one.
        if (list === null && current.categoryId !== null && changes.categoryId !== null && changes.categoryId !== current.categoryId) {
          const lineGroup = groupId ?? deps.newId();
          if (await moveLinesWithEntry(tx, current.id, current.categoryId, changes.categoryId, lineGroup, deps.newId, now)) groupId = lineGroup;
        }

        await transactions.update(current.id, changes, now);
        let itemListId: string | null = null;
        if (newList) {
          groupId ??= deps.newId();
          await removeTypedList(tx, current.id, groupId, deps.newId, now);
          if (items.length > 0) {
            const facts = { entryId: current.id, amountMinor: changes.amountMinor, date: changes.transactionDate, merchant: changes.merchant };
            itemListId = await insertTypedList(tx, facts, items, groupId, deps.newId, now);
          }
        }
        const next: TransactionSnapshot = { ...current, ...changes, updatedAt: now };
        const undoId = deps.newId();
        await createActionLogRepository(tx).insert(
          {
            id: undoId,
            entityType: 'transaction',
            entityId: current.id,
            actionType: 'update',
            previous: current,
            next,
            ...(groupId === undefined ? {} : { groupId }),
          },
          now,
        );
        return { status: 'updated', undoId, itemListId };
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
        const next: TransactionSnapshot = { ...current, updatedAt: now, deletedAt: now };
        const undoId = deps.newId();
        // The delete is a group so a bill's due date it paid reopens with it (SRS §23.5.15, D-56).
        const groupId = deps.newId();
        await createActionLogRepository(tx).insert(
          { id: undoId, entityType: 'transaction', entityId: id, actionType: 'delete', previous: current, next, groupId },
          now,
        );
        await reopenForDeletedEntry(tx, id, groupId, deps.newId(), now);
        await deleteLinksOfEntry(tx, id, groupId, deps.newId, now);
        // A shop-credit purchase takes its payable with it; undo brings both back.
        for (const iou of await createLoopRepository(tx).iousOfTransaction(id)) {
          await createHabitRepository(tx).setIouDeleted(iou.id, now, now);
          await createActionLogRepository(tx).insert(
            { id: deps.newId(), entityType: 'iou_entry', entityId: iou.id, actionType: 'delete', previous: { id: iou.id }, next: null, groupId },
            now,
          );
        }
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
          if (log.groupId !== null) {
            await restoreLinkAmounts(tx, log.groupId, now);
            await restoreReceiptDate(tx, log.groupId, now);
            await restoreMovedLines(tx, log.groupId);
            await removeListsOfGroup(tx, log.groupId, now);
            await restoreLinksOfGroup(tx, log.groupId, now);
          }
        } else {
          await transactions.setDeleted(current.id, null, now);
          if (log.groupId !== null) {
            await relinkAfterRestore(tx, log.groupId, current.id, now);
            await restoreLinksOfGroup(tx, log.groupId, now);
            for (const entry of await logs.listGroup(log.groupId)) {
              if (entry.entityType === 'iou_entry' && entry.actionType === 'delete') {
                await createHabitRepository(tx).setIouDeleted(entry.entityId, null, now);
              }
            }
          }
        }
        if (log.groupId !== null) await logs.markGroupUndone(log.groupId, now);
        const restored: TransactionSnapshot = {
          ...current,
          ...(undone === 'update' ? changesOf(before.data) : {}),
          updatedAt: now,
          deletedAt: null,
        };
        if (log.groupId === null) await logs.markUndone(log.id, now);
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
