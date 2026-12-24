import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { applyDatabaseKey } from '@/db/encryption';
import { createSettingsRepository } from '@/db/repositories/settings-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { createResetService, type ResetServiceDeps } from '@/services/reset-service';

import { fillLedger } from '../helpers/ledger-fixture';
import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';
import { openSqlcipherDatabase, sqlcipherAvailable } from '../helpers/sqlcipher-executor';

const NOW = new Date('2026-12-24T10:00:00.000Z');
const clock = () => NOW;
const STAMP = '2026-12-09T10:00:00.000Z';

async function open(): Promise<TestDatabase> {
  const db = createTestDatabase();
  await configureConnection(db.executor);
  await initializeSchema(db.executor, clock);
  return db;
}

/** Every row of every table, without the times rows were written. */
async function everything(db: SqlExecutor): Promise<Record<string, unknown[]>> {
  const tables = await db.getAll<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%' ORDER BY name");
  const dump: Record<string, unknown[]> = {};
  for (const { name } of tables) {
    const rows = await db.getAll<Record<string, unknown>>(`SELECT * FROM "${name}"`);
    dump[name] = rows.map((row) => ({ ...row, created_at: null, updated_at: null })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return dump;
}

describe('reset all data (D-244)', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = await open();
    await fillLedger(db.executor);
    // What the fixture lacks: a user's own category and group, a renamed default, phone-only rows.
    const x = db.executor;
    await x.run("INSERT INTO category_groups (id, name, icon, sort_order, created_at, updated_at) VALUES ('g-1', 'Mine', 'heart', 9, ?, ?)", [STAMP, STAMP]);
    await x.run("INSERT INTO categories (id, name, icon, color, type, group_id, created_at, updated_at) VALUES ('c-own', 'Mine', 'heart', '#112233', 'expense', 'g-1', ?, ?)", [STAMP, STAMP]);
    await x.run("UPDATE categories SET name = 'Khabar', deleted_at = ? WHERE id = 'cat_food'", [STAMP]);
    await x.run("INSERT INTO derived_cache (key, ledger_version, day, value, created_at) VALUES ('k', 1, '2026-12-09', '1', ?)", [STAMP]);
    const settings = createSettingsRepository(x, clock);
    await settings.write('language', 'bn');
    await settings.write('themeMode', 'dark');
    await settings.write('widgetAmounts', true);
    await settings.write('currency', { code: 'USD', symbol: '$' });
  });
  afterEach(() => db.close());

  const service = (deps: Partial<ResetServiceDeps> = {}) =>
    createResetService({
      db: db.executor,
      files: { removals: [] },
      scanOpen: () => false,
      importRunning: () => false,
      reload: async () => undefined,
      clock,
      ...deps,
    });

  it('leaves exactly what a new install has, plus the language and theme', async () => {
    const version = async () => (await db.executor.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state'))?.v ?? 0;
    const before = await version();
    // A rule that names the one before it: SQLite refuses to delete the older one first.
    expect(await db.executor.getAll('SELECT id FROM habit_rules WHERE previous_id IS NOT NULL')).toHaveLength(1);
    expect(await service().resetAll()).toEqual({ filesLeft: false });

    const fresh = await open();
    const { ledger_state: _counter, settings: kept, ...rest } = await everything(db.executor);
    const { ledger_state: _freshCounter, settings: _none, ...expected } = await everything(fresh.executor);
    fresh.close();
    expect(rest).toEqual(expected);
    expect(kept).toEqual([
      expect.objectContaining({ key: 'language', value: '"bn"' }),
      expect.objectContaining({ key: 'themeMode', value: '"dark"' }),
    ]);
    expect(await version()).toBeGreaterThan(before);
    expect((await createSettingsRepository(db.executor).readAll()).currency).toEqual({ code: 'BDT', symbol: '৳' });
    expect(await db.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('can run twice, and the app opens normally afterwards', async () => {
    await service().resetAll();
    const once = await everything(db.executor);
    await service().resetAll();
    await initializeSchema(db.executor, clock);
    const { ledger_state: _a, ...again } = await everything(db.executor);
    const { ledger_state: _b, ...first } = once;
    expect(again).toEqual(first);
  });

  it('changes nothing, files included, when the database fails halfway', async () => {
    const before = await everything(db.executor);
    const removed = jest.fn(async () => undefined);
    const broken: SqlExecutor = {
      ...db.executor,
      transaction: (task) =>
        db.executor.transaction((tx) =>
          task({
            ...tx,
            run: (sql, params) => (sql.startsWith('INSERT INTO category_groups') ? Promise.reject(new Error('disk full')) : tx.run(sql, params)),
          }),
        ),
    };
    await expect(service({ db: broken, files: { removals: [removed] } }).resetAll()).rejects.toMatchObject({ code: 'FAILED' });
    expect(removed).not.toHaveBeenCalled();
    expect(await everything(db.executor)).toEqual(before);
  });

  it('waits for an open scan or a model import, and touches nothing', async () => {
    const before = await everything(db.executor);
    await expect(service({ scanOpen: () => true }).resetAll()).rejects.toMatchObject({ code: 'SCAN_OPEN' });
    await expect(service({ importRunning: () => true }).resetAll()).rejects.toMatchObject({ code: 'IMPORT_RUNNING' });
    expect(await everything(db.executor)).toEqual(before);
  });

  it('says so when a file stays behind, still removes the others and still reloads', async () => {
    const other = jest.fn(async () => undefined);
    const reload = jest.fn(async () => Promise.reject(new Error('later')));
    const failing = () => {
      throw new Error('in use');
    };
    expect(await service({ files: { removals: [failing, other] }, reload }).resetAll()).toEqual({ filesLeft: true });
    expect(other).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect((await service().currentLedger()).transactionCount).toBe(0);
  });
});

(sqlcipherAvailable ? describe : describe.skip)('reset on the encrypted database', () => {
  it('gives the space back and opens again with the same key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pl-reset-'));
    const path = join(dir, 'ledger.db');
    const connect = async () => {
      const db = openSqlcipherDatabase(path);
      await applyDatabaseKey(db.executor, 'a1'.repeat(32));
      await db.executor.exec('PRAGMA journal_mode = WAL');
      await configureConnection(db.executor);
      await initializeSchema(db.executor, clock);
      return db;
    };
    try {
      const db = await connect();
      await fillLedger(db.executor);
      await db.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, notes, created_at, updated_at)
         WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000)
         SELECT 'many-' || i, 'expense', 100, 'cat_food', '2026-05-05', 'manual', hex(randomblob(100)), '${STAMP}', '${STAMP}' FROM n`,
      );
      await db.executor.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      const before = statSync(path).size;
      const reset = createResetService({ db: db.executor, files: { removals: [] }, scanOpen: () => false, importRunning: () => false, reload: async () => undefined, clock });
      await reset.resetAll();
      expect(statSync(path).size).toBeLessThan(before / 2);
      expect(statSync(`${path}-wal`).size).toBe(0);
      await db.close();

      const again = await connect();
      expect(await again.executor.getFirst('SELECT count(*) AS n FROM transactions')).toEqual({ n: 0 });
      expect(await again.executor.getAll('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
      await again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
