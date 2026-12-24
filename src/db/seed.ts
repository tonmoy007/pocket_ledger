import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import { DEFAULT_GROUPS } from '@/domain/category/groups';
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
        // A default added by a later release goes to the end of the user's order, in its group (D-104).
        `INSERT OR IGNORE INTO categories (id, name, icon, color, type, is_default, spend_class, group_id, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories), ?, ?)`,
        [category.id, category.name, category.icon, category.color, category.type, category.spendClass, category.groupId, now, now],
      );
      inserted += result.changes;
    }
    return inserted;
  });
}

/**
 * Puts the default groups back after every row was deleted, as migration 010 wrote them. Only for a
 * reset: on a normal start the groups are the user's to rename and are never touched.
 */
export async function insertDefaultGroups(db: SqlExecutor, clock: Clock = systemClock): Promise<void> {
  const now = toUtcTimestamp(clock());
  for (const [index, group] of DEFAULT_GROUPS.entries()) {
    await db.run('INSERT INTO category_groups (id, name, icon, is_default, sort_order, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?)', [
      group.id,
      group.name,
      group.icon,
      index + 1,
      now,
      now,
    ]);
  }
}
