import type { CategoryGroup } from '@/domain/category/groups';
import { isItemKind, type ItemKind } from '@/domain/lines/item-kinds';
import type { MerchantAliasKind } from '@/domain/lines/shop-reader';

import type { SqlExecutor } from '../sql-executor';

/**
 * Parent groups, remembered line names (item aliases) and remembered shop ids (merchant aliases),
 * migration 010. Only reviewed, parameterised SQL.
 */

export interface ItemAlias {
  readonly id: string;
  readonly aliasKey: string;
  readonly categoryId: string;
  readonly itemKind: ItemKind | null;
  readonly useCount: number;
  readonly updatedAt: string;
}

export interface MerchantAlias {
  readonly id: string;
  readonly kind: MerchantAliasKind;
  readonly value: string;
  readonly merchant: string;
  readonly useCount: number;
}

interface GroupRow {
  id: string;
  name: string;
  icon: string;
  is_default: number;
  sort_order: number;
  updated_at: string;
}

interface AliasRow {
  id: string;
  alias_key: string;
  category_id: string;
  item_kind: string | null;
  use_count: number;
  updated_at: string;
}

function toGroup(row: GroupRow): CategoryGroup {
  return { id: row.id, name: row.name, icon: row.icon, isDefault: row.is_default === 1, sortOrder: row.sort_order, updatedAt: row.updated_at };
}

function toAlias(row: AliasRow): ItemAlias {
  return {
    id: row.id,
    aliasKey: row.alias_key,
    categoryId: row.category_id,
    itemKind: row.item_kind !== null && isItemKind(row.item_kind) ? row.item_kind : null,
    useCount: row.use_count,
    updatedAt: row.updated_at,
  };
}

export interface LineCategoryRepository {
  /** Live groups in the user's order. */
  listGroups(): Promise<CategoryGroup[]>;
  findGroup(id: string): Promise<CategoryGroup | null>;
  insertGroup(group: { readonly id: string; readonly name: string; readonly icon: string }, now: string): Promise<void>;
  renameGroup(id: string, name: string, now: string): Promise<void>;
  setGroupOrder(ids: readonly string[], now: string): Promise<void>;
  /** Category id → group id, for every category (hidden ones too). */
  categoryGroups(): Promise<Map<string, string>>;
  setCategoryGroup(categoryId: string, groupId: string, now: string): Promise<void>;

  /** Every live item alias, most used first. */
  listAliases(): Promise<ItemAlias[]>;
  findAlias(aliasKey: string): Promise<ItemAlias | null>;
  insertAlias(alias: { readonly id: string; readonly aliasKey: string; readonly categoryId: string; readonly itemKind: ItemKind | null }, now: string): Promise<void>;
  /** Moves an alias to a category (and kind); bumps its use count. */
  updateAlias(id: string, categoryId: string, itemKind: ItemKind | null, useCount: number, now: string): Promise<void>;
  /** Keys the user made the app forget and has not taught again. */
  listForgottenKeys(): Promise<string[]>;
  deleteAlias(id: string, now: string): Promise<void>;
  /** Puts back a forgotten alias, unless another live alias took its key since. Returns whether it came back. */
  restoreAlias(id: string, now: string): Promise<boolean>;

  findMerchantAlias(kind: MerchantAliasKind, value: string): Promise<MerchantAlias | null>;
  /** Inserts or, when the kind and value are known, points them to `merchant` and bumps the count. */
  upsertMerchantAlias(alias: { readonly id: string; readonly kind: MerchantAliasKind; readonly value: string; readonly merchant: string; readonly merchantKey: string | null }, now: string): Promise<void>;
  listMerchantAliases(): Promise<MerchantAlias[]>;
}

export function createLineCategoryRepository(db: SqlExecutor): LineCategoryRepository {
  const ALIAS_COLUMNS = 'id, alias_key, category_id, item_kind, use_count, updated_at';
  return {
    async listGroups() {
      const rows = await db.getAll<GroupRow>(
        'SELECT id, name, icon, is_default, sort_order, updated_at FROM category_groups WHERE deleted_at IS NULL ORDER BY sort_order, rowid',
      );
      return rows.map(toGroup);
    },

    async findGroup(id) {
      const row = await db.getFirst<GroupRow>(
        'SELECT id, name, icon, is_default, sort_order, updated_at FROM category_groups WHERE id = ? AND deleted_at IS NULL',
        [id],
      );
      return row === null ? null : toGroup(row);
    },

    async insertGroup(group, now) {
      await db.run(
        `INSERT INTO category_groups (id, name, icon, is_default, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, 0, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM category_groups), ?, ?)`,
        [group.id, group.name, group.icon, now, now],
      );
    },

    async renameGroup(id, name, now) {
      await db.run('UPDATE category_groups SET name = ?, updated_at = ? WHERE id = ?', [name, now, id]);
    },

    async setGroupOrder(ids, now) {
      for (const [index, id] of ids.entries()) {
        await db.run('UPDATE category_groups SET sort_order = ?, updated_at = ? WHERE id = ? AND sort_order <> ?', [index + 1, now, id, index + 1]);
      }
    },

    async categoryGroups() {
      const rows = await db.getAll<{ id: string; group_id: string | null }>('SELECT id, group_id FROM categories');
      return new Map(rows.filter((row) => row.group_id !== null).map((row) => [row.id, row.group_id as string]));
    },

    async setCategoryGroup(categoryId, groupId, now) {
      await db.run('UPDATE categories SET group_id = ?, updated_at = ? WHERE id = ?', [groupId, now, categoryId]);
    },

    async listAliases() {
      const rows = await db.getAll<AliasRow>(
        `SELECT ${ALIAS_COLUMNS} FROM item_aliases WHERE deleted_at IS NULL ORDER BY use_count DESC, updated_at DESC`,
      );
      return rows.map(toAlias);
    },

    async findAlias(aliasKey) {
      const row = await db.getFirst<AliasRow>(`SELECT ${ALIAS_COLUMNS} FROM item_aliases WHERE alias_key = ? AND deleted_at IS NULL`, [aliasKey]);
      return row === null ? null : toAlias(row);
    },

    async insertAlias(alias, now) {
      await db.run(
        `INSERT INTO item_aliases (id, alias_key, category_id, item_kind, use_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        [alias.id, alias.aliasKey, alias.categoryId, alias.itemKind, now, now],
      );
    },

    async updateAlias(id, categoryId, itemKind, useCount, now) {
      await db.run('UPDATE item_aliases SET category_id = ?, item_kind = ?, use_count = ?, updated_at = ? WHERE id = ?', [
        categoryId,
        itemKind,
        useCount,
        now,
        id,
      ]);
    },

    async listForgottenKeys() {
      const rows = await db.getAll<{ alias_key: string }>(
        `SELECT DISTINCT alias_key FROM item_aliases a WHERE deleted_at IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM item_aliases b WHERE b.alias_key = a.alias_key AND b.deleted_at IS NULL)`,
      );
      return rows.map((row) => row.alias_key);
    },

    async deleteAlias(id, now) {
      await db.run('UPDATE item_aliases SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id]);
    },

    async restoreAlias(id, now) {
      const row = await db.getFirst<{ alias_key: string }>('SELECT alias_key FROM item_aliases WHERE id = ? AND deleted_at IS NOT NULL', [id]);
      if (row === null) return false;
      const taken = await db.getFirst<{ id: string }>('SELECT id FROM item_aliases WHERE alias_key = ? AND deleted_at IS NULL', [row.alias_key]);
      if (taken !== null) return false;
      await db.run('UPDATE item_aliases SET deleted_at = NULL, updated_at = ? WHERE id = ?', [now, id]);
      return true;
    },

    async findMerchantAlias(kind, value) {
      const row = await db.getFirst<{ id: string; kind: MerchantAliasKind; value: string; merchant: string; use_count: number }>(
        'SELECT id, kind, value, merchant, use_count FROM merchant_aliases WHERE kind = ? AND value = ? AND deleted_at IS NULL',
        [kind, value],
      );
      return row === null ? null : { id: row.id, kind: row.kind, value: row.value, merchant: row.merchant, useCount: row.use_count };
    },

    async upsertMerchantAlias(alias, now) {
      const existing = await db.getFirst<{ id: string; use_count: number }>(
        'SELECT id, use_count FROM merchant_aliases WHERE kind = ? AND value = ? AND deleted_at IS NULL',
        [alias.kind, alias.value],
      );
      if (existing === null) {
        await db.run(
          `INSERT INTO merchant_aliases (id, kind, value, merchant, merchant_key, use_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          [alias.id, alias.kind, alias.value, alias.merchant, alias.merchantKey, now, now],
        );
        return;
      }
      await db.run('UPDATE merchant_aliases SET merchant = ?, merchant_key = ?, use_count = ?, updated_at = ? WHERE id = ?', [
        alias.merchant,
        alias.merchantKey,
        existing.use_count + 1,
        now,
        existing.id,
      ]);
    },

    async listMerchantAliases() {
      const rows = await db.getAll<{ id: string; kind: MerchantAliasKind; value: string; merchant: string; use_count: number }>(
        'SELECT id, kind, value, merchant, use_count FROM merchant_aliases WHERE deleted_at IS NULL ORDER BY use_count DESC',
      );
      return rows.map((row) => ({ id: row.id, kind: row.kind, value: row.value, merchant: row.merchant, useCount: row.use_count }));
    },
  };
}
