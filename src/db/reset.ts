import type { SettingKey } from '@/domain/settings/settings';
import { systemClock, type Clock } from '@/utils/clock';

import { insertDefaultGroups, seedDefaultCategories } from './seed';
import type { SqlExecutor } from './sql-executor';

/** How the app looks is not data: a Bangla user must not land in English after a reset. */
export const SETTINGS_KEPT_ON_RESET: readonly SettingKey[] = ['language', 'themeMode'];

/** The write counter only goes up, so nothing cached from the old ledger can look current (D-53). */
const COUNTER_TABLE = 'ledger_state';

/**
 * Deletes every row the user or the app wrote and puts the default categories and groups back, in
 * one transaction: on any failure nothing has changed. It empties every table it finds, so a table
 * added by a later migration is included without being listed here (D-244).
 */
export async function eraseAllData(db: SqlExecutor, clock: Clock = systemClock): Promise<void> {
  await db.transaction(async (tx) => {
    // References are checked at the end, when every table is empty, so the order does not matter.
    await tx.exec('PRAGMA defer_foreign_keys = ON');
    const tables = await tx.getAll<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name <> ?",
      [COUNTER_TABLE],
    );
    for (const { name } of tables) {
      if (name === 'settings') {
        await tx.run('DELETE FROM settings WHERE key NOT IN (SELECT value FROM json_each(?))', [JSON.stringify(SETTINGS_KEPT_ON_RESET)]);
      } else {
        // The name comes from the schema, never from data.
        await tx.run(`DELETE FROM "${name}"`);
      }
    }
    await insertDefaultGroups(tx, clock);
    await seedDefaultCategories(tx, clock);
  });
}

/** Gives the freed space back, so deleted rows do not stay in the file or its log. Best effort. */
export async function compactDatabase(db: SqlExecutor): Promise<void> {
  try {
    await db.exec('VACUUM');
    await db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    // The rows are already gone from the ledger, and the file is encrypted either way.
  }
}
