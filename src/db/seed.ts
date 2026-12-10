import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import type { SqlExecutor } from './sql-executor';

/**
 * Inserts missing default categories. Idempotent: existing rows (including
 * user-edited or soft-deleted defaults) are left untouched.
 * Returns the number of rows inserted.
 */
export async function seedDefaultCategories(db: SqlExecutor, clock: Clock = systemClock): Promise<number> {
  const now = toUtcTimestamp(clock());
  return db.transaction(async (tx) => {
    let inserted = 0;
    for (const category of DEFAULT_CATEGORIES) {
      const result = await tx.run(
        `INSERT OR IGNORE INTO categories (id, name, icon, color, type, is_default, spend_class, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
        [category.id, category.name, category.icon, category.color, category.type, category.spendClass, now, now],
      );
      inserted += result.changes;
    }
    return inserted;
  });
}
