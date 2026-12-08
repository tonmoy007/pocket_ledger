import { systemClock, type Clock } from '@/utils/clock';

import { DatabaseInitError } from './errors';
import { migrate, type MigrationResult } from './migrate';
import { seedDefaultCategories } from './seed';
import type { SqlExecutor } from './sql-executor';

/** Per-connection settings. `foreign_keys` is off by default in SQLite and must be enabled on every connection. */
export async function configureConnection(db: SqlExecutor): Promise<void> {
  await db.exec('PRAGMA foreign_keys = ON');
  const row = await db.getFirst<{ foreign_keys: number }>('PRAGMA foreign_keys');
  if (row?.foreign_keys !== 1) {
    throw new DatabaseInitError('FOREIGN_KEYS_DISABLED', 'SQLite foreign key enforcement could not be enabled');
  }
}

export interface SchemaInitResult {
  readonly migration: MigrationResult;
  readonly seededCategories: number;
}

export async function initializeSchema(db: SqlExecutor, clock: Clock = systemClock): Promise<SchemaInitResult> {
  const migration = await migrate(db);
  const seededCategories = await seedDefaultCategories(db, clock);
  return { migration, seededCategories };
}
