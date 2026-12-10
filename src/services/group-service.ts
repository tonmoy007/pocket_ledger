import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createLineCategoryRepository } from '@/db/repositories/line-category-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { ManagedCategory } from '@/domain/category/category';
import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import {
  MAX_GROUPS,
  groupNameSchema,
  moveCategoryInputSchema,
  newGroupInputSchema,
  renameGroupInputSchema,
  type CategoryGroup,
} from '@/domain/category/groups';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/**
 * Parent groups (D-103): rename, reorder, add up to twelve, and move a category between them.
 * Groups only arrange categories. Totals still come from entries, and no amount changes here.
 */

export type GroupErrorCode = 'INVALID_INPUT' | 'NOT_FOUND' | 'CHANGED_ELSEWHERE' | 'NAME_TAKEN' | 'TOO_MANY';

export class GroupError extends Error {
  readonly code: GroupErrorCode;

  constructor(code: GroupErrorCode) {
    super(`Group change refused: ${code}`);
    this.name = 'GroupError';
    this.code = code;
  }
}

export interface GroupWithCategories {
  readonly group: CategoryGroup;
  readonly categories: readonly ManagedCategory[];
}

export interface GroupService {
  listGroups(): Promise<CategoryGroup[]>;
  /** Groups in order, each with its categories in the user's category order (hidden ones too). */
  listWithCategories(): Promise<GroupWithCategories[]>;
  /** Category id → group id. */
  categoryGroups(): Promise<Map<string, string>>;
  add(input: unknown): Promise<CategoryGroup>;
  rename(input: unknown): Promise<void>;
  reorder(ids: readonly string[]): Promise<void>;
  moveCategory(input: unknown): Promise<void>;
}

const nameKey = (name: string) => name.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();

export function createGroupService(deps: { readonly db: SqlExecutor; readonly clock?: Clock }): GroupService {
  const clock = deps.clock ?? systemClock;
  const now = () => toUtcTimestamp(clock());

  return {
    listGroups: () => createLineCategoryRepository(deps.db).listGroups(),

    async listWithCategories() {
      const lines = createLineCategoryRepository(deps.db);
      const [groups, map, categories] = await Promise.all([lines.listGroups(), lines.categoryGroups(), createCategoryRepository(deps.db).listManaged()]);
      const known = new Set(groups.map((group) => group.id));
      const fallbackId = known.has('grp_other') ? 'grp_other' : groups[groups.length - 1]?.id;
      const groupOf = (categoryId: string) => {
        const groupId = map.get(categoryId);
        return groupId !== undefined && known.has(groupId) ? groupId : fallbackId;
      };
      const shown = categories.filter((category) => category.id !== UNTRACKED_CATEGORY_ID);
      return groups.map((group) => ({ group, categories: shown.filter((category) => groupOf(category.id) === group.id) }));
    },

    categoryGroups: () => createLineCategoryRepository(deps.db).categoryGroups(),

    async add(input) {
      const parsed = newGroupInputSchema.safeParse(input);
      if (!parsed.success) throw new GroupError('INVALID_INPUT');
      const at = now();
      return deps.db.transaction(async (tx) => {
        const repository = createLineCategoryRepository(tx);
        const groups = await repository.listGroups();
        const existing = groups.find((group) => group.id === parsed.data.id);
        if (existing !== undefined) return existing;
        if (groups.length >= MAX_GROUPS) throw new GroupError('TOO_MANY');
        if (groups.some((group) => nameKey(group.name) === nameKey(parsed.data.name))) throw new GroupError('NAME_TAKEN');
        await repository.insertGroup({ id: parsed.data.id, name: parsed.data.name, icon: 'folder-outline' }, at);
        const created = await repository.findGroup(parsed.data.id);
        if (created === null) throw new GroupError('NOT_FOUND');
        return created;
      });
    },

    async rename(input) {
      const parsed = renameGroupInputSchema.safeParse(input);
      if (!parsed.success) throw new GroupError('INVALID_INPUT');
      const at = now();
      await deps.db.transaction(async (tx) => {
        const repository = createLineCategoryRepository(tx);
        const current = await repository.findGroup(parsed.data.id);
        if (current === null) throw new GroupError('NOT_FOUND');
        if (current.updatedAt !== parsed.data.expectedUpdatedAt) throw new GroupError('CHANGED_ELSEWHERE');
        if (current.name === parsed.data.name) return;
        const groups = await repository.listGroups();
        if (groups.some((group) => group.id !== current.id && nameKey(group.name) === nameKey(parsed.data.name))) throw new GroupError('NAME_TAKEN');
        await repository.renameGroup(current.id, parsed.data.name, at);
      });
    },

    async reorder(ids) {
      if (new Set(ids).size !== ids.length) throw new GroupError('INVALID_INPUT');
      const at = now();
      await deps.db.transaction(async (tx) => {
        const repository = createLineCategoryRepository(tx);
        const groups = await repository.listGroups();
        const known = new Set(groups.map((group) => group.id));
        if (ids.length !== groups.length || ids.some((id) => !known.has(id))) throw new GroupError('INVALID_INPUT');
        await repository.setGroupOrder(ids, at);
      });
    },

    async moveCategory(input) {
      const parsed = moveCategoryInputSchema.safeParse(input);
      if (!parsed.success) throw new GroupError('INVALID_INPUT');
      const at = now();
      await deps.db.transaction(async (tx) => {
        const repository = createLineCategoryRepository(tx);
        if ((await repository.findGroup(parsed.data.groupId)) === null) throw new GroupError('NOT_FOUND');
        const category = await createCategoryRepository(tx).findSnapshot(parsed.data.categoryId);
        if (category === null || category.id === UNTRACKED_CATEGORY_ID) throw new GroupError('NOT_FOUND');
        await repository.setCategoryGroup(category.id, parsed.data.groupId, at);
      });
    },
  };
}

/** Exposed for the screen's inline check. */
export const isGroupNameValid = (name: string) => groupNameSchema.safeParse(name).success;
