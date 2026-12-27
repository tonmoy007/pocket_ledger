import { z } from 'zod';

import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import { fitsType } from '@/domain/category/category';
import { canTakeReceipt } from '@/domain/receipt-link/link-rules';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { createLineCategoryService } from './line-category-service';

export type EntryCategoryErrorCode =
  /** The entry or the line does not exist or was deleted. */
  | 'NOT_FOUND'
  /** The entry changed after the screen read it; reload first. */
  | 'CHANGED_ELSEWHERE'
  | 'CATEGORY_NOT_FOUND';

/** Messages are for diagnostics and never contain amounts or names. */
export class EntryCategoryError extends Error {
  readonly code: EntryCategoryErrorCode;

  constructor(code: EntryCategoryErrorCode) {
    super(`Item category change refused: ${code}`);
    this.name = 'EntryCategoryError';
    this.code = code;
  }
}

/**
 * How an entry's receipt items count by category (D-270). Only the choices are written here; the
 * amounts per category follow in the database, in the same transaction.
 */
export interface EntryCategoryService {
  /** Files a saved receipt line under a category, also for the same item next time (D-108). */
  setLine(lineId: string, categoryId: string): Promise<void>;
  /** Counts the entry whole under its own category, or by its items again. */
  setOneCategory(transactionId: string, expectedUpdatedAt: string, oneCategory: boolean): Promise<void>;
}

export interface EntryCategoryServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

export function createEntryCategoryService(deps: EntryCategoryServiceDeps): EntryCategoryService {
  const clock = deps.clock ?? systemClock;

  return {
    async setLine(lineId, categoryId) {
      const line = await deps.db.transaction(async (tx) => {
        const receipts = createReceiptRepository(tx);
        const found = await receipts.findLine(lineId);
        if (found === null) throw new EntryCategoryError('NOT_FOUND');
        const category = await createCategoryRepository(tx).findActiveById(categoryId);
        if (category === null || !fitsType(category.type, 'expense') || category.id === UNTRACKED_CATEGORY_ID) {
          throw new EntryCategoryError('CATEGORY_NOT_FOUND');
        }
        await receipts.setLineCategory(lineId, categoryId);
        return found;
      });
      // The line is saved either way; remembering it for next time is a help, not part of the change.
      await createLineCategoryService(deps)
        .learn([{ name: line.name, categoryId, itemKind: line.itemKind }])
        .catch(() => undefined);
    },

    async setOneCategory(transactionId, expectedUpdatedAt, oneCategory) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const transactions = createTransactionRepository(tx);
        const entry = await transactions.findSnapshot(transactionId);
        if (entry === null || entry.deletedAt !== null || !canTakeReceipt(entry)) throw new EntryCategoryError('NOT_FOUND');
        if (entry.updatedAt !== expectedUpdatedAt) throw new EntryCategoryError('CHANGED_ELSEWHERE');
        await transactions.setOneCategory(transactionId, oneCategory, now);
      });
    },
  };
}

const movedLinesSchema = z.object({ lineIds: z.array(z.string()), categoryId: z.string() });

/**
 * When an entry's own category changes, its receipt lines filed under the old one follow, so the part
 * the user sees as "the entry" is the part that moves. Lines under other categories stay.
 */
export async function moveLinesWithEntry(
  tx: SqlExecutor,
  transactionId: string,
  from: string,
  to: string,
  groupId: string,
  newId: () => string,
  now: string,
): Promise<boolean> {
  const receipts = createReceiptRepository(tx);
  const lineIds = await receipts.linesOfEntry(transactionId, from);
  if (lineIds.length === 0) return false;
  await receipts.moveLines(lineIds, from, to);
  await createActionLogRepository(tx).insert(
    {
      id: newId(),
      entityType: 'receipt_line',
      entityId: transactionId,
      actionType: 'update',
      previous: { lineIds, categoryId: from },
      next: { lineIds, categoryId: to },
      groupId,
    },
    now,
  );
  return true;
}

/** Puts back the lines `moveLinesWithEntry` moved in this group, except any the user filed again since. */
export async function restoreMovedLines(tx: SqlExecutor, groupId: string): Promise<void> {
  for (const entry of await createActionLogRepository(tx).listGroup(groupId)) {
    if (entry.entityType !== 'receipt_line') continue;
    const before = movedLinesSchema.safeParse(entry.previous);
    const after = movedLinesSchema.safeParse(entry.next);
    if (before.success && after.success) {
      await createReceiptRepository(tx).moveLines(before.data.lineIds, after.data.categoryId, before.data.categoryId);
    }
  }
}
