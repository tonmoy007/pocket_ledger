import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository, type CategoryRepository } from '@/db/repositories/category-repository';
import { createLineCategoryRepository } from '@/db/repositories/line-category-repository';
import { createReceiptRepository } from '@/db/repositories/receipt-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import {
  SPEND_CLASSES,
  canMergeInto,
  categoryActionResultSchema,
  categoryEditInputSchema,
  categoryNameKey,
  categorySnapshotSchema,
  fitsType,
  newCategoryInputSchema,
  type CategoryActionResult,
  type CategorySnapshot,
  type ManagedCategory,
} from '@/domain/category/category';
import { CATEGORY_COLORS, CATEGORY_ICONS } from '@/domain/category/category-style';
import type { CategoryType, SpendClass } from '@/domain/category/default-categories';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { UndoError } from './transaction-service';

export type CategoryErrorCode =
  | 'INVALID_INPUT'
  /** No such category, or it is hidden when it must be live (or live when it must be hidden). */
  | 'NOT_FOUND'
  /** It changed after the user opened it; reload before trying again. */
  | 'CHANGED_ELSEWHERE'
  /** Another live category has the same name. */
  | 'NAME_TAKEN'
  /** Entries of the type being removed are filed under it. */
  | 'TYPE_IN_USE'
  /** It is the last live category for income or for expenses. */
  | 'LAST_OF_TYPE'
  /** Merging into itself, into a hidden category, or into one that cannot hold its entries. */
  | 'MERGE_INVALID';

/** Messages are for diagnostics and never contain names. */
export class CategoryError extends Error {
  readonly code: CategoryErrorCode;
  readonly fields: readonly string[];

  constructor(code: CategoryErrorCode, fields: readonly string[] = []) {
    super(`Category change refused: ${code}`);
    this.name = 'CategoryError';
    this.code = code;
    this.fields = fields;
  }
}

export interface CreateCategoryResult {
  /** `already_saved`: this id was saved earlier, so nothing was written again. */
  readonly status: 'saved' | 'already_saved';
  readonly categoryId: string;
}

export type UpdateCategoryResult = { readonly status: 'updated'; readonly undoId: string } | { readonly status: 'unchanged' };

export interface MergeCategoryResult {
  readonly undoId: string;
  readonly movedCount: number;
}

export interface CategoryUndoResult {
  readonly categoryId: string;
  readonly undone: 'update' | 'hide' | 'merge';
}

export interface CategoryService {
  /** Every category, hidden ones last in the screen, with live usage counts. */
  listManaged(): Promise<ManagedCategory[]>;
  create(input: unknown): Promise<CreateCategoryResult>;
  /** Rename, recolour, change icon or type. Refused when entries of a removed type use it. */
  update(input: unknown): Promise<UpdateCategoryResult>;
  setPinned(id: string, pinned: boolean): Promise<void>;
  /** Essential, discretionary or neutral (D-52, SRS §23.2 rule 6). Any category, default or not. */
  setSpendClass(id: string, spendClass: SpendClass): Promise<void>;
  /** Saves the order of the given ids (all of them, or one type's). */
  reorder(ids: readonly string[]): Promise<void>;
  /** Removes it from pickers. Its entries keep it and still count in totals. */
  hide(id: string, expectedUpdatedAt: string): Promise<{ readonly undoId: string }>;
  /** Brings a hidden category back. */
  unhide(id: string): Promise<void>;
  /** Moves every entry of `fromId` to `toId` and hides `fromId`, in one database transaction. */
  merge(fromId: string, toId: string, expectedUpdatedAt: string): Promise<MergeCategoryResult>;
  /** Restores the state before an edit, hide or merge, if nothing happened to the category since. */
  undo(undoId: string): Promise<CategoryUndoResult>;
}

export interface CategoryServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

const TYPES_HELD: Readonly<Record<CategoryType, readonly ('income' | 'expense')[]>> = {
  income: ['income'],
  expense: ['expense'],
  both: ['income', 'expense'],
};

function invalid(issues: readonly { path: readonly PropertyKey[] }[]): CategoryError {
  return new CategoryError(
    'INVALID_INPUT',
    issues.map((issue) => issue.path.map(String).join('.')),
  );
}

async function assertNameFree(categories: CategoryRepository, name: string, exceptId: string | null): Promise<void> {
  const key = categoryNameKey(name);
  const others = await categories.listActiveNames(exceptId);
  if (others.some((other) => categoryNameKey(other.name) === key)) throw new CategoryError('NAME_TAKEN', ['name']);
}

/**
 * After `change` (a new type, or null when hidden), at least one live category must still take
 * income and one take expenses, so the entry form always has something to offer.
 */
async function assertBothTypesCovered(
  categories: CategoryRepository,
  change: { readonly id: string; readonly type: CategoryType | null },
): Promise<void> {
  const types = (await categories.listActive()).flatMap((category) => {
    if (category.id !== change.id) return [category.type];
    return change.type === null ? [] : [change.type];
  });
  for (const type of ['income', 'expense'] as const) {
    if (!types.some((held) => fitsType(held, type))) throw new CategoryError('LAST_OF_TYPE');
  }
}

export function createCategoryService(deps: CategoryServiceDeps): CategoryService {
  const clock = deps.clock ?? systemClock;
  const now = () => toUtcTimestamp(clock());

  return {
    listManaged: () => createCategoryRepository(deps.db).listManaged(),

    async create(input) {
      const parsed = newCategoryInputSchema.safeParse(input);
      if (!parsed.success) throw invalid(parsed.error.issues);
      const category = parsed.data;
      const at = now();

      const status = await deps.db.transaction(async (tx) => {
        const categories = createCategoryRepository(tx);
        if ((await categories.findSnapshot(category.id)) !== null) return 'already_saved' as const;
        await assertNameFree(categories, category.name, null);
        if (category.groupId != null && (await createLineCategoryRepository(tx).findGroup(category.groupId)) === null) {
          throw new CategoryError('INVALID_INPUT', ['groupId']);
        }
        await categories.insert(category, at);
        const created = await categories.findSnapshot(category.id);
        await createActionLogRepository(tx).insert(
          {
            id: deps.newId(),
            entityType: 'category',
            entityId: category.id,
            actionType: 'create',
            previous: null,
            next: { category: created },
          },
          at,
        );
        return 'saved' as const;
      });
      return { status, categoryId: category.id };
    },

    async update(input) {
      const parsed = categoryEditInputSchema.safeParse(input);
      if (!parsed.success) throw invalid(parsed.error.issues);
      const edit = parsed.data;
      const at = now();

      return deps.db.transaction(async (tx): Promise<UpdateCategoryResult> => {
        const categories = createCategoryRepository(tx);
        const current = await categories.findSnapshot(edit.id);
        if (!current || current.deletedAt !== null || edit.id === UNTRACKED_CATEGORY_ID) throw new CategoryError('NOT_FOUND');
        if (current.updatedAt !== edit.expectedUpdatedAt) throw new CategoryError('CHANGED_ELSEWHERE');

        // A default may keep its seeded icon and colour; anything new must come from the offered set.
        const badFields = [
          edit.icon !== current.icon && !(CATEGORY_ICONS as readonly string[]).includes(edit.icon) ? 'icon' : null,
          edit.color !== current.color && !(CATEGORY_COLORS as readonly string[]).includes(edit.color) ? 'color' : null,
        ].filter((field): field is string => field !== null);
        if (badFields.length > 0) throw new CategoryError('INVALID_INPUT', badFields);

        const fields = { name: edit.name, icon: edit.icon, color: edit.color, type: edit.type };
        if (
          fields.name === current.name &&
          fields.icon === current.icon &&
          fields.color === current.color &&
          fields.type === current.type
        ) {
          return { status: 'unchanged' };
        }

        if (categoryNameKey(fields.name) !== categoryNameKey(current.name)) {
          await assertNameFree(categories, fields.name, current.id);
        }
        if (fields.type !== current.type) {
          const used = await categories.countTransactionsByType(current.id);
          const dropped = TYPES_HELD[current.type].filter((type) => !fitsType(fields.type, type));
          if (dropped.some((type) => used[type] > 0)) throw new CategoryError('TYPE_IN_USE', ['type']);
          await assertBothTypesCovered(categories, { id: current.id, type: fields.type });
        }

        await categories.update(current.id, fields, at);
        const next: CategorySnapshot = { ...current, ...fields, updatedAt: at };
        const undoId = deps.newId();
        const result: CategoryActionResult = { category: next };
        await createActionLogRepository(tx).insert(
          { id: undoId, entityType: 'category', entityId: current.id, actionType: 'update', previous: current, next: result },
          at,
        );
        return { status: 'updated', undoId };
      });
    },

    async setPinned(id, pinned) {
      const at = now();
      await deps.db.transaction(async (tx) => {
        const categories = createCategoryRepository(tx);
        const current = await categories.findSnapshot(id);
        if (!current || current.deletedAt !== null) throw new CategoryError('NOT_FOUND');
        if (current.pinned !== pinned) await categories.setPinned(id, pinned, at);
      });
    },

    async setSpendClass(id, spendClass) {
      if (!(SPEND_CLASSES as readonly string[]).includes(spendClass)) throw new CategoryError('INVALID_INPUT', ['spendClass']);
      await deps.db.transaction(async (tx) => {
        const categories = createCategoryRepository(tx);
        if ((await categories.findSnapshot(id)) === null) throw new CategoryError('NOT_FOUND');
        await categories.setSpendClass(id, spendClass);
      });
    },

    async reorder(ids) {
      if (new Set(ids).size !== ids.length || ids.some((id) => typeof id !== 'string' || id.length === 0)) {
        throw new CategoryError('INVALID_INPUT', ['ids']);
      }
      await deps.db.transaction(async (tx) => {
        const categories = createCategoryRepository(tx);
        const all = (await categories.listManaged()).map((category) => category.id);
        const known = new Set(all);
        if (ids.some((id) => !known.has(id))) throw new CategoryError('NOT_FOUND');
        // The listed ids take the slots they already occupy, so reordering one type leaves the other alone.
        const listed = new Set(ids);
        const queue = [...ids];
        const merged = all.map((id) => (listed.has(id) ? (queue.shift() ?? id) : id));
        await categories.setOrder(merged);
      });
    },

    async hide(id, expectedUpdatedAt) {
      const at = now();
      return deps.db.transaction(async (tx) => {
        const categories = createCategoryRepository(tx);
        const current = await categories.findSnapshot(id);
        if (!current || current.deletedAt !== null || id === UNTRACKED_CATEGORY_ID) throw new CategoryError('NOT_FOUND');
        if (current.updatedAt !== expectedUpdatedAt) throw new CategoryError('CHANGED_ELSEWHERE');
        await assertBothTypesCovered(categories, { id, type: null });

        await categories.setDeleted(id, at, at);
        const result: CategoryActionResult = { category: { ...current, updatedAt: at, deletedAt: at } };
        const undoId = deps.newId();
        await createActionLogRepository(tx).insert(
          { id: undoId, entityType: 'category', entityId: id, actionType: 'delete', previous: current, next: result },
          at,
        );
        return { undoId };
      });
    },

    async unhide(id) {
      const at = now();
      await deps.db.transaction(async (tx) => {
        const categories = createCategoryRepository(tx);
        const current = await categories.findSnapshot(id);
        if (!current || current.deletedAt === null) throw new CategoryError('NOT_FOUND');
        await categories.setDeleted(id, null, at);
        await createActionLogRepository(tx).insert(
          {
            id: deps.newId(),
            entityType: 'category',
            entityId: id,
            actionType: 'restore',
            previous: current,
            next: { category: { ...current, updatedAt: at, deletedAt: null } },
          },
          at,
        );
      });
    },

    async merge(fromId, toId, expectedUpdatedAt) {
      // "Untracked" is never merged into or out of (D-51).
      if (fromId === toId || fromId === UNTRACKED_CATEGORY_ID || toId === UNTRACKED_CATEGORY_ID) throw new CategoryError('MERGE_INVALID');
      const at = now();
      return deps.db.transaction(async (tx) => {
        const categories = createCategoryRepository(tx);
        const from = await categories.findSnapshot(fromId);
        if (!from || from.deletedAt !== null) throw new CategoryError('NOT_FOUND');
        if (from.updatedAt !== expectedUpdatedAt) throw new CategoryError('CHANGED_ELSEWHERE');
        const to = await categories.findSnapshot(toId);
        if (!to || to.deletedAt !== null || !canMergeInto(from.type, to.type)) throw new CategoryError('MERGE_INVALID');

        const ids = await categories.listTransactionIds(fromId);
        const movedCount = await categories.moveTransactions(ids, fromId, toId, at);
        const receipts = createReceiptRepository(tx);
        const lineIds = await receipts.linesInCategory(fromId);
        await receipts.moveLines(lineIds, fromId, toId);
        await categories.setDeleted(fromId, at, at);

        const result: CategoryActionResult = {
          category: { ...from, updatedAt: at, deletedAt: at },
          mergedInto: toId,
          movedTransactionIds: ids,
          movedLineIds: lineIds,
        };
        const undoId = deps.newId();
        await createActionLogRepository(tx).insert(
          { id: undoId, entityType: 'category', entityId: fromId, actionType: 'delete', previous: from, next: result },
          at,
        );
        return { undoId, movedCount };
      });
    },

    async undo(undoId) {
      const at = now();
      return deps.db.transaction(async (tx): Promise<CategoryUndoResult> => {
        const logs = createActionLogRepository(tx);
        const log = await logs.findById(undoId);
        if (!log || log.entityType !== 'category' || (log.actionType !== 'update' && log.actionType !== 'delete')) {
          throw new UndoError('NOT_FOUND');
        }
        if (log.undoneAt !== null) throw new UndoError('ALREADY_UNDONE');
        if ((await logs.latestIdFor('category', log.entityId)) !== log.id) throw new UndoError('NOT_LATEST');

        const before = categorySnapshotSchema.safeParse(log.previous);
        const after = categoryActionResultSchema.safeParse(log.next);
        if (!before.success || !after.success || before.data.id !== log.entityId) throw new UndoError('CANNOT_UNDO');

        const categories = createCategoryRepository(tx);
        const current = await categories.findSnapshot(log.entityId);
        if (!current || current.updatedAt !== after.data.category.updatedAt || current.deletedAt !== after.data.category.deletedAt) {
          throw new UndoError('CANNOT_UNDO');
        }

        let undone: CategoryUndoResult['undone'];
        if (log.actionType === 'update') {
          const previous = before.data;
          await categories.update(current.id, { name: previous.name, icon: previous.icon, color: previous.color, type: previous.type }, at);
          undone = 'update';
        } else {
          await categories.setDeleted(current.id, null, at);
          const { mergedInto, movedTransactionIds, movedLineIds } = after.data;
          if (mergedInto !== undefined) {
            // Entries the user moved again since the merge stay where they are.
            await categories.moveTransactions(movedTransactionIds ?? [], mergedInto, current.id, at);
            await createReceiptRepository(tx).moveLines(movedLineIds ?? [], mergedInto, current.id);
            undone = 'merge';
          } else {
            undone = 'hide';
          }
        }

        const restored = await categories.findSnapshot(current.id);
        await logs.markUndone(log.id, at);
        await logs.insert(
          {
            id: deps.newId(),
            entityType: 'category',
            entityId: current.id,
            actionType: 'restore',
            previous: current,
            next: { category: restored },
          },
          at,
        );
        return { categoryId: current.id, undone };
      });
    },
  };
}
