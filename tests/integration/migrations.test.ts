import { configureConnection } from '@/db/bootstrap';
import { DatabaseInitError } from '@/db/errors';
import { getSchemaVersion, migrate } from '@/db/migrate';
import { MIGRATIONS, type Migration } from '@/db/migrations';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const EXPECTED_TABLES = [
  'action_logs',
  'budgets',
  'categories',
  'insight_dismissals',
  'receipt_items',
  'receipts',
  'recurring_expenses',
  'settings',
  'transactions',
];

const EXPECTED_INDEXES = [
  'idx_action_logs_created',
  'idx_action_logs_entity',
  'idx_budgets_category',
  'idx_receipt_items_category',
  'idx_receipt_items_receipt',
  'idx_recurring_category',
  'idx_recurring_next_due',
  'idx_transactions_category',
  'idx_transactions_date',
  'idx_transactions_deleted',
  'idx_transactions_merchant',
  'idx_transactions_receipt',
];

async function namesOf(db: TestDatabase, type: 'table' | 'index'): Promise<string[]> {
  const rows = await db.executor.getAll<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name",
    [type],
  );
  return rows.map((row) => row.name);
}

describe('migrate', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
  });

  afterEach(() => db.close());

  it('creates every table and index on a fresh database', async () => {
    const result = await migrate(db.executor);

    expect(result).toEqual({ fromVersion: 0, toVersion: MIGRATIONS.length, applied: [1] });
    expect(await namesOf(db, 'table')).toEqual(EXPECTED_TABLES);
    expect(await namesOf(db, 'index')).toEqual(EXPECTED_INDEXES);
  });

  it('creates STRICT tables', async () => {
    await migrate(db.executor);
    const rows = await db.executor.getAll<{ name: string; strict: number }>(
      "SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND name NOT LIKE 'sqlite_%'",
    );
    expect(rows).toHaveLength(EXPECTED_TABLES.length);
    expect(rows.every((row) => row.strict === 1)).toBe(true);
  });

  it('is a no-op when re-run', async () => {
    await migrate(db.executor);
    const second = await migrate(db.executor);
    expect(second).toEqual({ fromVersion: 1, toVersion: 1, applied: [] });
  });

  it('rejects a database created by a newer app version', async () => {
    await db.executor.exec('PRAGMA user_version = 99');
    await expect(migrate(db.executor)).rejects.toMatchObject({ code: 'SCHEMA_TOO_NEW' });
  });

  it('rolls back a failing migration and keeps the previous version', async () => {
    const broken: Migration = {
      version: 2,
      name: 'broken',
      up: 'CREATE TABLE should_not_exist (id TEXT) STRICT; INSERT INTO missing_table VALUES (1);',
    };

    const error = await migrate(db.executor, [...MIGRATIONS, broken]).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DatabaseInitError);
    expect(error).toMatchObject({ code: 'MIGRATION_FAILED' });
    expect(await getSchemaVersion(db.executor)).toBe(1);
    expect(await namesOf(db, 'table')).not.toContain('should_not_exist');
  });

  it('rejects non-contiguous migration lists', async () => {
    const gap: Migration = { version: 3, name: 'gap', up: 'SELECT 1;' };
    await expect(migrate(db.executor, [...MIGRATIONS, gap])).rejects.toMatchObject({ code: 'MIGRATION_INVALID' });
    expect(await getSchemaVersion(db.executor)).toBe(0);
  });
});
