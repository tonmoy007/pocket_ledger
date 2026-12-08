import type { Category } from '@/domain/category/category';
import type { CategoryType } from '@/domain/category/default-categories';

import type { SqlExecutor } from '../sql-executor';

interface CategoryRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: CategoryType;
  is_default: number;
}

const COLUMNS = 'id, name, icon, color, type, is_default';

function toCategory(row: CategoryRow): Category {
  return { id: row.id, name: row.name, icon: row.icon, color: row.color, type: row.type, isDefault: row.is_default === 1 };
}

export interface CategoryRepository {
  /** Categories that are not deleted, defaults first in their seeded order. */
  listActive(): Promise<Category[]>;
  findActiveById(id: string): Promise<Category | null>;
}

export function createCategoryRepository(db: SqlExecutor): CategoryRepository {
  return {
    async listActive() {
      const rows = await db.getAll<CategoryRow>(
        `SELECT ${COLUMNS} FROM categories WHERE deleted_at IS NULL ORDER BY is_default DESC, rowid`,
      );
      return rows.map(toCategory);
    },
    async findActiveById(id) {
      const row = await db.getFirst<CategoryRow>(`SELECT ${COLUMNS} FROM categories WHERE id = ? AND deleted_at IS NULL`, [id]);
      return row ? toCategory(row) : null;
    },
  };
}
