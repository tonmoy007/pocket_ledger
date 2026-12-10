import { BACKED_UP_TABLES, BACKUP_EXCLUDED_TABLES, isBackedUpTable } from '@/db/backup-tables';
import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

/**
 * D-54: every table is either in the backup or on the named exclusion list. A migration that adds a
 * table fails here until the table is put in one list. Ledger tables must also bump ledger_version
 * (D-53) so caches never outlive a write.
 */
describe('backup table coverage (D-54)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor);
  });

  afterAll(() => db.close());

  async function tables(): Promise<string[]> {
    const rows = await db.executor.getAll<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
    );
    return rows.map((row) => row.name);
  }

  it('puts every table in exactly one list', async () => {
    const excluded = Object.keys(BACKUP_EXCLUDED_TABLES);
    const unlisted = (await tables()).filter((name) => !isBackedUpTable(name) && !excluded.includes(name));
    expect(unlisted).toEqual([]);
    expect(BACKED_UP_TABLES.filter((name) => excluded.includes(name))).toEqual([]);
  });

  it('lists no backed-up table that the schema does not have', async () => {
    const present = await tables();
    expect(BACKED_UP_TABLES.filter((name) => !present.includes(name))).toEqual([]);
  });

  it('bumps ledger_version on writes to every backed-up table except the undo log', async () => {
    const rows = await db.executor.getAll<{ tbl_name: string; name: string }>(
      "SELECT tbl_name, name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg\\_%\\_ledger\\_%' ESCAPE '\\'",
    );
    for (const table of BACKED_UP_TABLES.filter((name) => name !== 'action_logs')) {
      const names = rows.filter((row) => row.tbl_name === table).map((row) => row.name).sort();
      expect({ table, names }).toEqual({
        table,
        names: [`trg_${table}_ledger_delete`, `trg_${table}_ledger_insert`, `trg_${table}_ledger_update`],
      });
    }
  });
});
