import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { applyDatabaseKey } from '@/db/encryption';
import { BackupError } from '@/db/errors';
import type { CsvLabels } from '@/domain/export/transactions-csv';
import { backupFileName, createBackupService, type BackupPlatform, type BackupService } from '@/services/backup-service';

import { openSqlcipherDatabase, sqlcipherAvailable, type SqlcipherTestDatabase } from '../helpers/sqlcipher-executor';

const describeSqlcipher = sqlcipherAvailable ? describe : describe.skip;

const NOW = new Date('2026-12-10T04:30:00.000Z');
const PASSPHRASE = 'আমার হিসাব 2026';

const LABELS: CsvLabels = {
  headers: {
    date: 'Date',
    type: 'Type',
    amount: 'Amount',
    currency: 'Currency',
    category: 'Category',
    merchant: 'Merchant',
    description: 'Description',
    notes: 'Notes',
    source: 'Source',
    receipts: 'Receipts',
    id: 'ID',
  },
  types: { income: 'Income', expense: 'Expense' },
  sources: { manual: 'Typed', voice: 'Voice', receipt: 'Receipt', recurring: 'Bill paid', reconcile: 'Pocket Check', paste: 'Pasted' },
};

async function openKeyed(path: string, keyHex: string): Promise<SqlcipherTestDatabase> {
  const db = openSqlcipherDatabase(path);
  await applyDatabaseKey(db.executor, keyHex);
  await configureConnection(db.executor);
  return db;
}

describeSqlcipher('backup service', () => {
  let dir: string;
  let outbox: string;
  let inbox: string;
  let main: SqlcipherTestDatabase;
  let shared: { path: string; kind: string; bytes: Buffer }[];
  let shareFails: boolean;
  let afterRestore: jest.Mock;
  let service: BackupService;

  const platform = (): BackupPlatform => ({
    files: {
      sizeOf: async (path) => (existsSync(path) ? statSync(path).size : null),
      remove: async (path) => {
        for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(`${path}${suffix}`, { force: true });
      },
    },
    outboxPath: (name) => {
      mkdirSync(outbox, { recursive: true });
      return join(outbox, name);
    },
    scratchPath: () => join(inbox, 'restore-scratch.db'),
    clearOutbox: async () => rmSync(outbox, { recursive: true, force: true }),
    writeText: async (path, text) => writeFileSync(path, text, 'utf8'),
    share: async (path, kind) => {
      if (shareFails) throw new Error('no share target');
      shared.push({ path, kind, bytes: readFileSync(path) });
    },
    pickBackupFile: async () => {
      const last = shared.at(-1);
      if (!last) return null;
      const target = join(inbox, 'picked.plbackup');
      copyFileSync(last.path, target);
      return { path: target, name: 'pocketledger.plbackup' };
    },
    scratchOpener: { open: (path, keyHex) => openKeyed(path, keyHex) },
    randomKeyHex: async () => 'e5'.repeat(32),
    appVersion: '0.1.0',
  });

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pl-service-'));
    outbox = join(dir, 'outbox');
    inbox = join(dir, 'inbox');
    mkdirSync(inbox);
    main = await openKeyed(join(dir, 'pocketledger.db'), 'a1'.repeat(32));
    await initializeSchema(main.executor, () => NOW);
    await main.executor.run(
      `INSERT INTO transactions (id, type, amount_minor, category_id, merchant, transaction_date, source, created_at, updated_at)
       VALUES ('t1', 'expense', 125050, 'cat_groceries', '=cmd', '2026-12-09', 'manual', ?, ?),
              ('t2', 'income', 5000000, 'cat_salary', NULL, '2026-12-01', 'manual', ?, ?),
              ('t3', 'expense', 100, 'cat_food', 'gone', '2026-12-02', 'manual', ?, ?)`,
      Array(6).fill(NOW.toISOString()),
    );
    await main.executor.run("UPDATE transactions SET deleted_at = ? WHERE id = 't3'", [NOW.toISOString()]);
    shared = [];
    shareFails = false;
    afterRestore = jest.fn(async () => undefined);
    service = createBackupService({ db: main.executor, platform: platform(), afterRestore, clock: () => NOW });
  });

  afterEach(async () => {
    await main.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('checks the passphrase before touching anything', async () => {
    expect(await service.createBackup('short', 'short')).toEqual({ status: 'invalid_passphrase', problem: 'TOO_SHORT' });
    expect(await service.createBackup(PASSPHRASE, `${PASSPHRASE}!`)).toEqual({
      status: 'invalid_passphrase',
      problem: 'MISMATCH',
    });
    expect(shared).toEqual([]);
  });

  it('backs up, shares an encrypted file, and restores it after a change', async () => {
    const result = await service.createBackup(PASSPHRASE, PASSPHRASE.normalize('NFD'));
    expect(result).toMatchObject({ status: 'shared', summary: { transactionCount: 2 } });
    expect(shared).toHaveLength(1);
    expect(shared[0]?.kind).toBe('backup');
    expect(shared[0]?.bytes.subarray(0, 15).toString('latin1')).not.toBe('SQLite format 3');

    await main.executor.run("DELETE FROM transactions WHERE id = 't2'");
    const file = await service.pickBackupFile();
    if (file === null) throw new Error('no file');
    const inspected = await service.inspect(file, PASSPHRASE);
    expect(inspected.backup.transactionCount).toBe(2);
    expect(inspected.current.transactionCount).toBe(1);

    await service.restore(file, PASSPHRASE);
    expect(await main.executor.getAll('SELECT id FROM transactions ORDER BY id')).toEqual([
      { id: 't1' },
      { id: 't2' },
      { id: 't3' },
    ]);
    expect(afterRestore).toHaveBeenCalledTimes(1);
    // The picked copy and the scratch file are gone.
    expect(readdirSync(inbox)).toEqual([]);
  });

  it('reports success when only the reload after a restore fails', async () => {
    await service.createBackup(PASSPHRASE, PASSPHRASE);
    afterRestore.mockRejectedValueOnce(new Error('store'));
    const file = await service.pickBackupFile();
    if (file === null) throw new Error('no file');
    await expect(service.restore(file, PASSPHRASE)).resolves.toMatchObject({ transactionCount: 2 });
  });

  it('keeps the ledger and deletes the picked copy when the restore fails', async () => {
    await service.createBackup(PASSPHRASE, PASSPHRASE);
    const file = await service.pickBackupFile();
    if (file === null) throw new Error('no file');
    await expect(service.restore(file, 'wrong passphrase')).rejects.toMatchObject({ code: 'CANNOT_OPEN' });
    expect(afterRestore).not.toHaveBeenCalled();
    expect(await main.executor.getAll('SELECT count(*) AS n FROM transactions')).toEqual([{ n: 3 }]);
    expect(readdirSync(inbox)).toEqual([]);
  });

  it('reports a share failure as a typed error and sweeps the outbox next time', async () => {
    shareFails = true;
    await expect(service.createBackup(PASSPHRASE, PASSPHRASE)).rejects.toBeInstanceOf(BackupError);
    expect(readdirSync(outbox)).toEqual([backupFileName(NOW)]);
    await service.sweep();
    expect(existsSync(outbox)).toBe(false);
  });

  it('exports live transactions to a formula-safe CSV', async () => {
    const count = await service.exportCsv(LABELS, (category) => category.name ?? 'None');
    expect(count).toBe(2);
    const csv = shared[0]?.bytes.toString('utf8') ?? '';
    expect(shared[0]?.kind).toBe('csv');
    expect(shared[0]?.path.endsWith('pocketledger-transactions-2026-12-10.csv')).toBe(true);
    expect(csv.split('\r\n')).toEqual([
      '﻿Date,Type,Amount,Currency,Category,Merchant,Description,Notes,Source,Receipts,ID',
      '2026-12-01,Income,50000.00,BDT,Salary,,,,Typed,0,t2',
      "2026-12-09,Expense,1250.50,BDT,Groceries,'=cmd,,,Typed,0,t1",
      '',
    ]);
  });

  it('exports only the entries of a report period, named after it', async () => {
    const count = await service.exportCsv(LABELS, (category) => category.name ?? 'None', { from: '2026-12-05', to: '2026-12-31' });
    expect(count).toBe(1);
    expect(shared[0]?.path.endsWith('pocketledger-transactions-2026-12-05-to-2026-12-31.csv')).toBe(true);
    expect(shared[0]?.bytes.toString('utf8')).toContain(',t1');
    expect(shared[0]?.bytes.toString('utf8')).not.toContain(',t2');
  });
});
