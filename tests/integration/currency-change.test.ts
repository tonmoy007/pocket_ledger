import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AMOUNT_COLUMN_LIST, CURRENCY_COLUMN_TABLES, DERIVED_AMOUNT_COLUMNS } from '@/db/amount-columns';
import { restoreBackup, writeEncryptedBackup, type BackupFiles } from '@/db/backup';
import { BACKED_UP_TABLES, DEVICE_ONLY_SETTING_KEYS } from '@/db/backup-tables';
import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { applyDatabaseKey } from '@/db/encryption';
import { createCurrencyChangeRepository } from '@/db/repositories/currency-change-repository';
import { readLedgerCurrency } from '@/db/repositories/ledger-currency';
import { createSettingsRepository } from '@/db/repositories/settings-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { createConverter, parseRate, type ConversionRate } from '@/domain/money/convert';
import { defaultSettings, resolveSettings } from '@/domain/settings/settings';
import { createCurrencyService, type CurrencyService, type SafetyVault } from '@/services/currency-service';
import { createTransactionService } from '@/services/transaction-service';

import { dumpLedger, fillLedger } from '../helpers/ledger-fixture';
import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';
import { openSqlcipherDatabase, sqlcipherAvailable, type SqlcipherTestDatabase } from '../helpers/sqlcipher-executor';

function rate(text: string, direction: ConversionRate['direction'] = 'per_new'): ConversionRate {
  const parsed = parseRate(text, direction);
  if (parsed === null) throw new Error('bad rate in test');
  return parsed;
}

const START = '2026-12-10T06:00:00.000Z';
const minorOf = async (db: SqlExecutor, table: string, column: string, id: string) =>
  (await db.getFirst<{ v: number }>(`SELECT ${column} AS v FROM ${table} WHERE id = ?`, [id]))?.v;
const sum = async (db: SqlExecutor, sql: string) => (await db.getFirst<{ v: number }>(sql))?.v;

describe('amount columns', () => {
  it('names every *_minor and currency column in the schema, and no other', async () => {
    const db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
    const rows = await db.executor.getAll<{ t: string; c: string }>(
      `SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' ORDER BY 1, 2`,
    );
    const inSchema = rows.filter((row) => row.c.endsWith('_minor')).map((row) => `${row.t}.${row.c}`);
    expect([...AMOUNT_COLUMN_LIST.map(([table, column]) => `${table}.${column}`), ...DERIVED_AMOUNT_COLUMNS].sort()).toEqual(inSchema.sort());
    expect(rows.filter((row) => row.c === 'currency').map((row) => row.t).sort()).toEqual([...CURRENCY_COLUMN_TABLES].sort());
    db.close();
  });
});

describe('converting every amount', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
    await fillLedger(db.executor);
  });
  afterEach(() => db.close());

  const convert = (to: 'USD' | 'JPY' | 'INR', typed: ConversionRate) =>
    db.executor.transaction((tx) => createCurrencyChangeRepository(tx).convertAmounts(createConverter(typed, to), 100));

  it('the fixture has an amount in every column', async () => {
    for (const [table, column] of AMOUNT_COLUMN_LIST) {
      expect({ table, column, n: await sum(db.executor, `SELECT count(${column}) AS v FROM ${table}`) }).not.toEqual({ table, column, n: 0 });
    }
  });

  it.each([
    ['USD', rate('122.5')],
    ['USD', rate('119.37')],
    ['USD', rate('0.0081967'.slice(0, 8), 'per_old')],
    ['INR', rate('0.7', 'per_old')],
    ['JPY', rate('1.27', 'per_old')],
  ] as const)('changes every column and keeps the sums whole (%s, %j)', async (to, typed) => {
    const before = new Map<string, number>();
    for (const [table, column] of AMOUNT_COLUMN_LIST) {
      for (const row of await db.executor.getAll<{ r: number; v: number }>(`SELECT rowid AS r, ${column} AS v FROM ${table} WHERE ${column} IS NOT NULL`)) {
        before.set(`${table}.${column}.${row.r}`, row.v);
      }
    }
    await convert(to, typed);
    const converter = createConverter(typed, to);
    for (const [table, column] of AMOUNT_COLUMN_LIST) {
      for (const row of await db.executor.getAll<{ r: number; v: number }>(`SELECT rowid AS r, ${column} AS v FROM ${table} WHERE ${column} IS NOT NULL`)) {
        const plain = converter.amount(before.get(`${table}.${column}.${row.r}`) ?? Number.NaN);
        // On its own rate, give or take the few smallest units that make sums add up.
        expect({ table, column, near: Math.abs(row.v - plain) <= 5 * converter.unitMinor }).toEqual({ table, column, near: true });
        expect(row.v % converter.unitMinor === 0).toBe(true);
      }
    }

    const x = db.executor;
    // Lines add up to the subtotal, and the subtotal with tax, discount and rounding to the total.
    expect(await sum(x, "SELECT sum(total_minor) AS v FROM receipt_items WHERE receipt_id = 'r-1'")).toBe(await minorOf(x, 'receipts', 'subtotal_minor', 'r-1'));
    expect(await sum(x, "SELECT subtotal_minor + tax_minor - discount_minor + rounding_minor AS v FROM receipts WHERE id = 'r-1'")).toBe(
      await minorOf(x, 'receipts', 'total_minor', 'r-1'),
    );
    expect(await sum(x, "SELECT sum(total_minor) AS v FROM receipt_items WHERE receipt_id = 'r-2'")).toBe(await minorOf(x, 'receipts', 'total_minor', 'r-2'));
    // What an item cost is its receipt line without the discount on it.
    expect(await minorOf(x, 'item_purchases', 'paid_minor', 'pu-1')).toBe(
      ((await minorOf(x, 'receipt_items', 'total_minor', 'ri-1')) ?? 0) - ((await minorOf(x, 'receipt_items', 'discount_minor', 'ri-1')) ?? 0),
    );
    // Entries equal their receipts, shared or whole.
    expect(await minorOf(x, 'transactions', 'amount_minor', 't-receipt')).toBe(await minorOf(x, 'receipts', 'total_minor', 'r-1'));
    expect(await sum(x, "SELECT sum(amount_minor) AS v FROM transaction_receipts WHERE receipt_id = 'r-2'")).toBe(await minorOf(x, 'receipts', 'total_minor', 'r-2'));
    expect(await minorOf(x, 'transactions', 'amount_minor', 't-half-1')).toBe(await minorOf(x, 'transaction_receipts', 'amount_minor', 'l-2'));
    expect(await minorOf(x, 'transactions', 'amount_minor', 't-half-2')).toBe(await minorOf(x, 'transaction_receipts', 'amount_minor', 'l-3'));
    // A settled debt stays settled; an open one has the converted open amount.
    const open = (party: string) =>
      sum(x, `SELECT sum(CASE WHEN kind LIKE 'repaid%' THEN -amount_minor ELSE amount_minor END) AS v FROM iou_entries WHERE party_id = '${party}'`);
    expect(await open('pt-1')).toBe(0);
    expect(await open('pt-2')).toBe(converter.amount(45_678 - 10_001));
    expect(await minorOf(x, 'iou_entries', 'amount_minor', 'i-5')).toBe(await minorOf(x, 'transactions', 'amount_minor', 't-credit'));
    // The Pocket Check is its places, and its gap is the recorded entry.
    expect(await sum(x, 'SELECT sum(amount_minor) AS v FROM balance_snapshots')).toBe(await minorOf(x, 'pocket_checks', 'total_minor', 'c-1'));
    expect(await sum(x, 'SELECT expected_minor - total_minor AS v FROM pocket_checks')).toBe(await minorOf(x, 'transactions', 'amount_minor', 't-gap'));
    // The salary is still shared out completely.
    expect(await sum(x, 'SELECT sum(amount_minor) AS v FROM pot_allocations')).toBe(await minorOf(x, 'transactions', 'amount_minor', 't-income'));
    expect(await sum(x, "SELECT amount_minor AS v FROM pot_allocations WHERE id = 'pa-3'")).toBe(0);
    // The smallest entry did not disappear.
    expect(await minorOf(x, 'transactions', 'amount_minor', 't-tiny')).toBe(converter.unitMinor);
    expect(await sum(x, "SELECT count(*) AS v FROM transactions WHERE updated_at <> '2026-12-09T10:00:00.000Z'")).toBe(0);
  });

  it('converts 20,000 entries quickly', async () => {
    await db.executor.run(
      `INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, created_at, updated_at)
       WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
       SELECT 'many-' || i, 'expense', 100 + i * 37, 'cat_food', '2026-05-05', 'manual', '${START}', '${START}' FROM n`,
    );
    const started = Date.now();
    await convert('USD', rate('122.5'));
    expect(await minorOf(db.executor, 'transactions', 'amount_minor', 'many-20000')).toBe(6_042);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe('the ledger currency', () => {
  it('is named from the newest entry when the setting is missing or damaged', async () => {
    const db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
    expect(await readLedgerCurrency(db.executor)).toBe('BDT');
    await fillLedger(db.executor);
    await db.executor.run("UPDATE transactions SET currency = 'USD'");
    for (const value of [null, 'not json', '{"code":"XXX","symbol":"?"}']) {
      await db.executor.run("DELETE FROM settings WHERE key = 'currency'");
      if (value !== null) await db.executor.run("INSERT INTO settings (key, value, updated_at) VALUES ('currency', ?, ?)", [value, START]);
      expect(await readLedgerCurrency(db.executor)).toBe('USD');
      expect((await createSettingsRepository(db.executor).readAll()).currency).toEqual({ code: 'USD', symbol: '$' });
    }
    db.close();
  });
});

const files: BackupFiles = {
  sizeOf: async (path) => (existsSync(path) ? statSync(path).size : null),
  remove: async (path) => {
    for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(`${path}${suffix}`, { force: true });
  },
};

(sqlcipherAvailable ? describe : describe.skip)('changing the currency, with the encrypted copy', () => {
  let folder: string;
  let db: SqlcipherTestDatabase;
  let service: CurrencyService;
  let keys: Map<string, string>;
  let now: Date;
  let scanning: boolean;
  let removedPhotos: string[];
  let reloads: number;
  const clock = () => now;

  const vault = (): SafetyVault => ({
    files,
    path: (slot) => join(folder, `before-${slot}.plbackup`),
    readKey: async (slot) => keys.get(slot) ?? null,
    writeKey: async (slot, key) => void keys.set(slot, key),
    removeKey: async (slot) => void keys.delete(slot),
    randomKeyHex: async () => Array.from({ length: 64 }, (_, i) => ((i * 7 + keys.size + now.getTime()) % 16).toString(16)).join(''),
    scratchPath: () => join(folder, 'scratch.db'),
    scratchOpener: {
      open: async () => {
        throw new Error('not needed for the same schema');
      },
    },
    appVersion: '0.0.0-test',
  });
  const create = (executor: SqlExecutor) =>
    createCurrencyService({
      db: executor,
      vault: vault(),
      scanOpen: () => scanning,
      removePhotos: async (id) => void removedPhotos.push(id),
      reload: async () => {
        reloads += 1;
      },
      clock,
    });
  const settings = async () => resolveSettings(await createSettingsRepository(db.executor).readAll(), defaultSettings('en'));
  const dump = () => dumpLedger(db.executor, BACKED_UP_TABLES, DEVICE_ONLY_SETTING_KEYS);
  const copies = () => (['a', 'b'] as const).filter((slot) => existsSync(join(folder, `before-${slot}.plbackup`)) || keys.has(slot));

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'pl-currency-'));
    keys = new Map();
    now = new Date(START);
    scanning = false;
    removedPhotos = [];
    reloads = 0;
    db = openSqlcipherDatabase(join(folder, 'main.db'));
    await applyDatabaseKey(db.executor, 'a1'.repeat(32));
    await db.executor.exec('PRAGMA journal_mode = WAL');
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
    service = create(db.executor);
  });
  afterEach(async () => {
    await db.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it('changes an empty ledger at once, without a copy, and writes new entries in the new currency', async () => {
    expect((await service.overview()).empty).toBe(true);
    await service.change({ kind: 'relabel', to: 'USD' });
    expect((await settings()).currency).toEqual({ code: 'USD', symbol: '$' });
    expect((await settings()).currencySafetyCopy).toBeNull();
    expect(copies()).toEqual([]);
    await createTransactionService({ db: db.executor, newId: () => 'log-1', clock }).addManual({
      id: 'new-1', type: 'expense', amountMinor: 500, categoryId: 'cat_food', transactionDate: '2026-12-10', merchant: null, description: null, notes: null,
    });
    expect(await sum(db.executor, "SELECT currency = 'USD' AS v FROM transactions WHERE id = 'new-1'")).toBe(1);
  });

  it('converts everything, and goes back to exactly what was there', async () => {
    await fillLedger(db.executor);
    const before = await dump();
    expect(await service.overview()).toMatchObject({ empty: false, current: { code: 'BDT' }, counts: { entries: 8, receipts: 2, debts: 6 } });
    expect(await service.checkRate(rate('122.5'), 'USD')).toEqual({ tooLarge: false, raisedEntries: 1 });
    expect(await service.checkRate(rate('99999', 'per_old'), 'USD')).toMatchObject({ tooLarge: true });

    await service.change({ kind: 'convert', to: 'USD', rate: rate('122.5') });
    const after = await settings();
    expect(after.currency).toEqual({ code: 'USD', symbol: '$' });
    expect(after.openingBalance).toEqual({ amountMinor: 40_816, date: '2026-01-01' });
    expect(after.quickAddItems[0]?.defaultAmountMinor).toBe(12);
    expect(after.shoppingBudgetMinor).toBe(1_633);
    expect(after.weekStart).toBe('saturday');
    expect(after.currencyHistory).toEqual([{ at: START, from: 'BDT', to: 'USD', direction: 'per_new', rate: '122.5' }]);
    expect(after.currencySafetyCopy).toMatchObject({ kind: 'convert', from: { code: 'BDT', symbol: '৳' }, expiresAt: '2026-12-17T06:00:00.000Z' });
    for (const table of CURRENCY_COLUMN_TABLES) expect(await sum(db.executor, `SELECT count(*) AS v FROM ${table} WHERE currency <> 'USD'`)).toBe(0);
    expect(await sum(db.executor, 'SELECT count(*) AS v FROM action_logs')).toBe(0);
    expect(reloads).toBe(1);
    expect(copies()).toHaveLength(1);

    now = new Date('2026-12-11T06:00:00.000Z');
    await createTransactionService({ db: db.executor, newId: () => 'log-1', clock }).addManual({
      id: 'later', type: 'expense', amountMinor: 500, categoryId: 'cat_food', transactionDate: '2026-12-11', merchant: null, description: null, notes: null,
    });
    expect(await service.touchedSinceChange()).toBe(1);
    await service.goBack();
    expect(await dump()).toEqual(before);
    expect((await settings()).currencySafetyCopy).toBeNull();
    expect(copies()).toEqual([]);
    await expect(service.goBack()).rejects.toMatchObject({ code: 'COPY_GONE' });
  });

  it('keeps the same numbers, except cents that the new currency does not have', async () => {
    await fillLedger(db.executor);
    await service.change({ kind: 'relabel', to: 'INR' });
    expect(await minorOf(db.executor, 'transactions', 'amount_minor', 't-credit')).toBe(45_678);
    expect((await settings()).currency).toEqual({ code: 'INR', symbol: '₹' });
    expect((await settings()).currencyHistory).toEqual([]);
    await service.change({ kind: 'relabel', to: 'JPY' });
    expect(await minorOf(db.executor, 'transactions', 'amount_minor', 't-credit')).toBe(45_700);
    // One copy only, of the state before the last change.
    expect(copies()).toHaveLength(1);
    await service.goBack();
    expect((await settings()).currency.code).toBe('INR');
  });

  it('starts fresh: nothing with an amount is left, names and settings stay, photos go when the copy does', async () => {
    await fillLedger(db.executor);
    const before = await dump();
    await service.change({ kind: 'start_fresh', to: 'USD' });
    const emptied = AMOUNT_COLUMN_LIST.map(([table, column]) => sum(db.executor, `SELECT count(${column}) AS v FROM ${table}`));
    expect(await Promise.all(emptied)).toEqual(AMOUNT_COLUMN_LIST.map(() => 0));
    expect((await service.overview()).empty).toBe(true);
    const kept = { parties: 2, money_places: 3, pots: 3, item_aliases: 1, habit_rules: 1, items: 2, shopping_items: 2, item_purchases: 2 };
    for (const [table, n] of Object.entries(kept)) expect({ table, n: await sum(db.executor, `SELECT count(*) AS v FROM ${table}`) }).toEqual({ table, n });
    expect((await settings()).weekStart).toBe('saturday');
    expect(removedPhotos).toEqual([]);

    now = new Date('2026-12-12T06:00:00.000Z');
    await service.sweep();
    expect(copies()).toHaveLength(1);
    await service.goBack();
    expect(await dump()).toEqual(before);
    expect(removedPhotos).toEqual([]);

    await service.change({ kind: 'start_fresh', to: 'USD' });
    now = new Date('2026-12-20T06:00:00.000Z');
    await service.sweep();
    expect(copies()).toEqual([]);
    expect((await settings()).currencySafetyCopy).toBeNull();
    expect(removedPhotos.sort()).toEqual(['r-1', 'r-2', 'r-3']);
  });

  it('changes nothing when it fails halfway, and leaves no copy behind', async () => {
    await fillLedger(db.executor);
    const before = await dump();
    const failing = (match: string, base: SqlExecutor): SqlExecutor => ({
      ...base,
      run: async (sql, params) => {
        if (sql.includes(match)) throw new Error('simulated crash');
        return base.run(sql, params);
      },
      transaction: (task) => base.transaction((tx) => task(failing(match, tx))),
    });
    for (const match of ['UPDATE wishes', 'UPDATE recurring_expenses SET currency', 'DELETE FROM workflow_runs']) {
      await expect(create(failing(match, db.executor)).change({ kind: 'convert', to: 'USD', rate: rate('122.5') })).rejects.toMatchObject({ code: 'CHANGE_FAILED' });
      expect(await dump()).toEqual(before);
      expect(copies()).toEqual([]);
    }
    await expect(create(failing('DELETE FROM receipts', db.executor)).change({ kind: 'start_fresh', to: 'USD' })).rejects.toMatchObject({ code: 'CHANGE_FAILED' });
    expect(await dump()).toEqual(before);
    await expect(create(failing('ATTACH', db.executor)).change({ kind: 'relabel', to: 'USD' })).rejects.toMatchObject({ code: 'COPY_FAILED' });
    expect(await dump()).toEqual(before);
  });

  it('refuses while a scan is open, for the same currency, and for a rate that makes amounts too large', async () => {
    await fillLedger(db.executor);
    scanning = true;
    await expect(service.change({ kind: 'relabel', to: 'USD' })).rejects.toMatchObject({ code: 'SCAN_OPEN' });
    scanning = false;
    await expect(service.change({ kind: 'relabel', to: 'BDT' })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(service.change({ kind: 'convert', to: 'USD', rate: rate('99999', 'per_old') })).rejects.toMatchObject({ code: 'TOO_LARGE' });
    expect(copies()).toEqual([]);
  });

  it('restores a taka backup as taka and a dollar backup as dollars, whatever the app is in', async () => {
    const passphrase = 'correct horse battery';
    const write = (name: string) => writeEncryptedBackup(db.executor, files, { path: join(folder, name), passphrase, appVersion: '1', writtenAt: START });
    await fillLedger(db.executor);
    // As from a version before D-204: no currency setting at all.
    expect(await sum(db.executor, "SELECT count(*) AS v FROM settings WHERE key = 'currency'")).toBe(0);
    expect((await write('taka')).currency).toBe('BDT');
    await service.change({ kind: 'convert', to: 'USD', rate: rate('122.5') });
    expect((await write('dollars')).currency).toBe('USD');

    await restoreBackup(db.executor, files, { path: join(folder, 'taka'), passphrase });
    expect((await settings()).currency).toEqual({ code: 'BDT', symbol: '৳' });
    expect(await readLedgerCurrency(db.executor)).toBe('BDT');
    await restoreBackup(db.executor, files, { path: join(folder, 'dollars'), passphrase });
    expect((await settings()).currency).toEqual({ code: 'USD', symbol: '$' });
    // The safety copy belongs to this phone: a backup neither carries it nor removes it.
    expect((await settings()).currencySafetyCopy).not.toBeNull();
  });
});
