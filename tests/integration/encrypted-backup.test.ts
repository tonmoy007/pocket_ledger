import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BACKUP_META_TABLE,
  inspectBackup,
  restoreBackup,
  writeEncryptedBackup,
  type BackupFiles,
  type ScratchDatabaseOpener,
} from '@/db/backup';
import { BACKED_UP_TABLES } from '@/db/backup-tables';
import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { applyDatabaseKey } from '@/db/encryption';
import { BackupError, type BackupErrorCode } from '@/db/errors';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import type { SqlExecutor } from '@/db/sql-executor';

import { openSqlcipherDatabase, sqlcipherAvailable, type SqlcipherTestDatabase } from '../helpers/sqlcipher-executor';

/**
 * Runs against the SQLCipher that expo-sqlite ships (built by `npm run test:sqlcipher`).
 * node:sqlite has no SQLCipher, so without that build these tests are skipped.
 */
const describeSqlcipher = sqlcipherAvailable ? describe : describe.skip;

const MAIN_KEY = 'a1'.repeat(32);
const SCRATCH_KEY = 'b2'.repeat(32);
const PASSPHRASE = 'correct horse battery';
const NOW = '2026-12-09T10:00:00.000Z';

const files: BackupFiles = {
  sizeOf: async (path) => (existsSync(path) ? statSync(path).size : null),
  remove: async (path) => {
    for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(`${path}${suffix}`, { force: true });
  },
};

async function openKeyed(path: string, keyHex: string): Promise<SqlcipherTestDatabase> {
  const db = openSqlcipherDatabase(path);
  await applyDatabaseKey(db.executor, keyHex);
  await db.executor.exec('PRAGMA journal_mode = WAL');
  await configureConnection(db.executor);
  return db;
}

const opener: ScratchDatabaseOpener = {
  open: async (path, keyHex) => openKeyed(path, keyHex),
};

async function addLedger(db: SqlExecutor, prefix: string, count: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO receipts (id, merchant, total_minor, ocr_status, created_at, updated_at, part_count)
       VALUES (?, 'স্বপ্ন সুপারশপ', 125050, 'completed', ?, ?, 1)`,
      [`${prefix}-r1`, NOW, NOW],
    );
    await tx.run(
      `INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, category_id, created_at)
       VALUES (?, ?, 1, 'চাল ৫ কেজি', 125050, 'cat_groceries', ?)`,
      [`${prefix}-ri1`, `${prefix}-r1`, NOW],
    );
    await tx.run(
      `INSERT INTO transactions (id, type, amount_minor, category_id, merchant, transaction_date, source, receipt_id, created_at, updated_at)
       VALUES (?, 'expense', 125050, 'cat_groceries', 'স্বপ্ন', '2026-01-03', 'receipt', ?, ?, ?)`,
      [`${prefix}-tr`, `${prefix}-r1`, NOW, NOW],
    );
    for (let i = 0; i < count; i += 1) {
      await tx.run(
        `INSERT INTO transactions (id, type, amount_minor, category_id, description, transaction_date, source, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, 'cat_food', ?, ?, 'manual', ?, ?, ?)`,
        [
          `${prefix}-t${i}`,
          i % 7 === 0 ? 'income' : 'expense',
          // Includes amounts far beyond 2^31 poisha.
          i === 0 ? 900_000_000_000_01 : 100 + i,
          `চা ${i}`,
          `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
          NOW,
          NOW,
          i === 5 ? NOW : null,
        ],
      );
    }
    // A bill with a paid due date: the occurrence references both the bill and the entry.
    await tx.run(
      `INSERT INTO recurring_expenses (id, name, amount_minor, category_id, merchant, frequency, start_date, next_due_date, origin, is_variable, created_at, updated_at)
       VALUES (?, 'ইন্টারনেট', 120000, 'cat_utilities', 'Link3', 'monthly', '2026-01-03', '2026-02-03', 'detected', 1, ?, ?)`,
      [`${prefix}-bill`, NOW, NOW],
    );
    await tx.run(
      `INSERT INTO recurring_occurrences (id, recurring_id, due_date, state, transaction_id, created_at, updated_at)
       VALUES (?, ?, '2026-01-03', 'paid', ?, ?, ?)`,
      [`${prefix}-occ`, `${prefix}-bill`, `${prefix}-tr`, NOW, NOW],
    );
    await tx.run(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('language', '"bn"', ?)`, [NOW]);
  });
}

/** Every row of every backed-up table with its rowid, in rowid order, so two ledgers compare exactly. */
async function fingerprint(db: SqlExecutor): Promise<Record<string, unknown[]>> {
  const result: Record<string, unknown[]> = {};
  for (const name of BACKED_UP_TABLES) {
    result[name] = await db.getAll(`SELECT rowid AS row_id, * FROM "${name}" ORDER BY rowid`);
  }
  return result;
}

async function ledgerVersion(db: SqlExecutor): Promise<number> {
  const row = await db.getFirst<{ v: number }>('SELECT ledger_version AS v FROM ledger_state WHERE id = 1');
  return row?.v ?? -1;
}

async function attachedSchemas(db: SqlExecutor): Promise<string[]> {
  const rows = await db.getAll<{ name: string }>('PRAGMA database_list');
  return rows.map((row) => row.name).filter((name) => name !== 'temp');
}

async function expectBackupError(promise: Promise<unknown>, code: BackupErrorCode): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(BackupError);
  await promise.catch((error: BackupError) => expect(error.code).toBe(code));
}

describeSqlcipher('encrypted backup and restore on SQLCipher', () => {
  let dir: string;
  let main: SqlcipherTestDatabase;
  let backupPath: string;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pl-backup-'));
    backupPath = join(dir, 'ledger.plbackup');
    main = await openKeyed(join(dir, 'pocketledger.db'), MAIN_KEY);
    await initializeSchema(main.executor, () => new Date(NOW));
    await addLedger(main.executor, 'a', 40);
  });

  afterEach(async () => {
    await main.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const write = (passphrase = PASSPHRASE, path = backupPath) =>
    writeEncryptedBackup(main.executor, files, { path, passphrase, appVersion: '0.1.0', writtenAt: NOW });

  it('writes an encrypted file that only the passphrase opens, with SQLCipher 4 key derivation', async () => {
    const summary = await write();
    expect(summary).toEqual({
      formatVersion: 1,
      schemaVersion: MIGRATIONS.length,
      appVersion: '0.1.0',
      writtenAt: NOW,
      transactionCount: 40, // 41 rows, one soft-deleted
      firstDate: '2026-01-03',
      lastDate: '2026-12-15',
      receiptCount: 1,
      currency: 'BDT',
    });

    const bytes = readFileSync(backupPath);
    expect(bytes.subarray(0, 15).toString('latin1')).not.toBe('SQLite format 3');
    expect(bytes.includes(Buffer.from('স্বপ্ন'))).toBe(false);
    expect(existsSync(`${backupPath}-journal`)).toBe(false);
    // The main database is untouched and has nothing attached afterwards.
    expect(await attachedSchemas(main.executor)).toEqual(['main']);

    // Open the file on its own, the way a fresh install would, and read the KDF settings.
    const fresh = openSqlcipherDatabase(backupPath);
    await fresh.executor.exec(`PRAGMA key = '${PASSPHRASE}'`); // test only: fixed passphrase
    const kdf = await fresh.executor.getFirst<{ kdf_iter: string }>('PRAGMA kdf_iter');
    const algorithm = await fresh.executor.getFirst<{ cipher_kdf_algorithm: string }>('PRAGMA cipher_kdf_algorithm');
    const count = await fresh.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM transactions');
    await fresh.close();
    expect(kdf?.kdf_iter).toBe('256000');
    expect(algorithm?.cipher_kdf_algorithm).toBe('PBKDF2_HMAC_SHA512');
    expect(count?.n).toBe(41);
  });

  it('leaves device-only tables out of the file and bumps the ledger version on restore (D-53, D-54)', async () => {
    const versionBefore = await ledgerVersion(main.executor);
    expect(versionBefore).toBeGreaterThan(0);
    await write();
    // Writing a backup is not a ledger write.
    expect(await ledgerVersion(main.executor)).toBe(versionBefore);

    const fresh = openSqlcipherDatabase(backupPath);
    await fresh.executor.exec(`PRAGMA key = '${PASSPHRASE}'`); // test only: fixed passphrase
    const stateRows = await fresh.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM ledger_state');
    await fresh.close();
    expect(stateRows?.n).toBe(0);

    await restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE });
    // The device's own counter survives and moves forward, so every cache built before is stale.
    expect(await ledgerVersion(main.executor)).toBeGreaterThan(versionBefore);
  });

  it('keeps the order of the undo log through a round trip', async () => {
    await main.executor.run(
      `INSERT INTO action_logs (id, entity_type, entity_id, action_type, created_at, group_id)
       VALUES ('z-first', 'transaction', 'a-t1', 'update', ?, 'g1'), ('a-second', 'transaction', 'a-t1', 'update', ?, 'g1')`,
      [NOW, NOW],
    );
    await write();
    await main.executor.run('DELETE FROM action_logs');
    await restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE });
    expect(await main.executor.getAll('SELECT id, group_id FROM action_logs ORDER BY rowid')).toEqual([
      { id: 'z-first', group_id: 'g1' },
      { id: 'a-second', group_id: 'g1' },
    ]);
  });

  it('restores the ledger exactly, replacing what is there instead of merging', async () => {
    const before = await fingerprint(main.executor);
    await write();

    await addLedger(main.executor, 'later', 3);
    await main.executor.run(`UPDATE transactions SET amount_minor = 1 WHERE id = 'a-t1'`);
    expect(await fingerprint(main.executor)).not.toEqual(before);

    const inspected = await inspectBackup(main.executor, files, backupPath, PASSPHRASE);
    expect(inspected.transactionCount).toBe(40);

    await restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE });
    expect(await fingerprint(main.executor)).toEqual(before);
    expect(await main.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    expect(await attachedSchemas(main.executor)).toEqual(['main']);
  });

  it('brings wallets, the wallet of each entry and moves between wallets back (D-262)', async () => {
    const run = main.executor.run.bind(main.executor);
    for (const [id, kind] of [['w-cash', 'cash'], ['w-bank', 'bank']]) {
      await run('INSERT INTO money_places (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id ?? '', id ?? '', kind ?? '', NOW, NOW]);
    }
    await run("UPDATE transactions SET money_place_id = 'w-cash' WHERE id = 'a-t1'", []);
    await run("INSERT INTO wallet_transfers (id, from_place_id, to_place_id, amount_minor, transfer_date, created_at, updated_at) VALUES ('m1', 'w-bank', 'w-cash', 5000, '2026-12-09', ?, ?)", [NOW, NOW]);
    const before = await fingerprint(main.executor);
    await write();
    await run('DELETE FROM wallet_transfers', []);
    await run('UPDATE transactions SET money_place_id = NULL', []);
    await restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE });
    expect(await fingerprint(main.executor)).toEqual(before);
    expect(await main.executor.getFirst("SELECT money_place_id AS w FROM transactions WHERE id = 'a-t1'", [])).toEqual({ w: 'w-cash' });
    expect(await main.executor.getFirst('SELECT from_place_id AS f, to_place_id AS t, amount_minor AS a FROM wallet_transfers', [])).toEqual({ f: 'w-bank', t: 'w-cash', a: 5000 });
  });

  it('brings item photos back on a fresh install (D-219)', async () => {
    await main.executor.run("INSERT INTO items (id, name, created_at, updated_at) VALUES ('i1', 'Tea', ?, ?)", [NOW, NOW]);
    await main.executor.run("INSERT INTO item_images (item_id, jpeg_base64, updated_at) VALUES ('i1', '/9j/4AAQSkZJRg==', ?)", [NOW]);
    await write();
    const other = await openKeyed(join(dir, 'photo.db'), 'd4'.repeat(32));
    try {
      await initializeSchema(other.executor, () => new Date(NOW));
      await restoreBackup(other.executor, files, { path: backupPath, passphrase: PASSPHRASE });
      expect(await other.executor.getAll('SELECT item_id, jpeg_base64 FROM item_images')).toEqual([{ item_id: 'i1', jpeg_base64: '/9j/4AAQSkZJRg==' }]);
    } finally {
      await other.close();
    }
  });

  it('restores into a fresh install with a different device key', async () => {
    const before = await fingerprint(main.executor);
    await write();

    const other = await openKeyed(join(dir, 'other.db'), 'c3'.repeat(32));
    try {
      await initializeSchema(other.executor, () => new Date(NOW));
      await restoreBackup(other.executor, files, { path: backupPath, passphrase: PASSPHRASE });
      expect(await fingerprint(other.executor)).toEqual(before);
    } finally {
      await other.close();
    }
  });

  it('accepts the same Bangla passphrase typed in composed or decomposed form', async () => {
    await write('আমার টাকা য় ২০২৬');
    const summary = await inspectBackup(main.executor, files, backupPath, 'আমার টাকা য় ২০২৬');
    expect(summary.transactionCount).toBe(40);
  });

  it('refuses a wrong passphrase and changes nothing', async () => {
    await write();
    const before = await fingerprint(main.executor);
    await expectBackupError(
      restoreBackup(main.executor, files, { path: backupPath, passphrase: 'wrong horse battery' }),
      'CANNOT_OPEN',
    );
    expect(await fingerprint(main.executor)).toEqual(before);
    expect(await attachedSchemas(main.executor)).toEqual(['main']);
  });

  it('detects a single changed byte anywhere in the file', async () => {
    await write();
    const before = await fingerprint(main.executor);
    const bytes = readFileSync(backupPath);
    const pageSize = 4096;
    expect(bytes.length).toBeGreaterThan(pageSize * 4);
    bytes[pageSize * 3 + 200] = (bytes[pageSize * 3 + 200] ?? 0) ^ 0x01;
    writeFileSync(backupPath, bytes);

    await expectBackupError(inspectBackup(main.executor, files, backupPath, PASSPHRASE), 'TAMPERED');
    await expectBackupError(restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE }), 'TAMPERED');
    expect(await fingerprint(main.executor)).toEqual(before);
  });

  it('refuses a truncated, empty or missing file', async () => {
    await write();
    const bytes = readFileSync(backupPath);
    writeFileSync(backupPath, bytes.subarray(0, 4096 * 2));
    await expect(inspectBackup(main.executor, files, backupPath, PASSPHRASE)).rejects.toBeInstanceOf(BackupError);

    writeFileSync(backupPath, Buffer.alloc(0));
    await expectBackupError(inspectBackup(main.executor, files, backupPath, PASSPHRASE), 'FILE_MISSING');

    const missing = join(dir, 'missing.plbackup');
    await expectBackupError(inspectBackup(main.executor, files, missing, PASSPHRASE), 'FILE_MISSING');
    // ATTACH would have created an empty file; the size check stops that.
    expect(existsSync(missing)).toBe(false);
  });

  it('refuses a backup from a newer app', async () => {
    await write();
    await main.executor.run('ATTACH DATABASE ? AS edit KEY ?', [backupPath, PASSPHRASE]);
    await main.executor.exec('PRAGMA edit.user_version = 99');
    await main.executor.run(`UPDATE edit.${BACKUP_META_TABLE} SET value = '99' WHERE key = 'schema_version'`);
    await main.executor.exec('DETACH DATABASE edit');

    const before = await fingerprint(main.executor);
    await expectBackupError(inspectBackup(main.executor, files, backupPath, PASSPHRASE), 'SCHEMA_TOO_NEW');
    await expectBackupError(
      restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE }),
      'SCHEMA_TOO_NEW',
    );
    expect(await fingerprint(main.executor)).toEqual(before);
  });

  it('refuses an encrypted database that is not a backup', async () => {
    const stranger = openSqlcipherDatabase(join(dir, 'stranger.db'));
    await stranger.executor.run('ATTACH DATABASE ? AS s KEY ?', [backupPath, PASSPHRASE]);
    await stranger.executor.exec('CREATE TABLE s.t (a INTEGER) STRICT');
    await stranger.executor.exec('DETACH DATABASE s');
    await stranger.close();
    await expectBackupError(inspectBackup(main.executor, files, backupPath, PASSPHRASE), 'NOT_A_BACKUP');
  });

  it('refuses a backup whose references are broken', async () => {
    await write();
    await main.executor.run('ATTACH DATABASE ? AS edit KEY ?', [backupPath, PASSPHRASE]);
    await main.executor.exec('PRAGMA foreign_keys = OFF');
    await main.executor.run(`UPDATE edit.transactions SET category_id = 'cat_missing' WHERE id = 'a-t2'`);
    await main.executor.exec('PRAGMA foreign_keys = ON');
    await main.executor.exec('DETACH DATABASE edit');
    await expectBackupError(inspectBackup(main.executor, files, backupPath, PASSPHRASE), 'FOREIGN_KEYS');
  });

  it('leaves the ledger exactly as it was when the restore fails part way', async () => {
    await write();
    await addLedger(main.executor, 'later', 3);
    const before = await fingerprint(main.executor);

    // Fails after the deletes and some inserts have run inside the transaction.
    const failing: SqlExecutor = {
      ...main.executor,
      transaction: (task) =>
        main.executor.transaction((tx) =>
          task({
            ...tx,
            run: async (sql, params) => {
              if (sql.startsWith('INSERT INTO main."transactions"')) throw new Error('simulated crash');
              return tx.run(sql, params);
            },
          }),
        ),
    };
    await expectBackupError(
      restoreBackup(failing, files, { path: backupPath, passphrase: PASSPHRASE }),
      'RESTORE_FAILED',
    );
    expect(await fingerprint(main.executor)).toEqual(before);
    expect(await attachedSchemas(main.executor)).toEqual(['main']);
  });

  it('migrates a backup from an older schema on a scratch copy, then restores it', async () => {
    // A ledger written by an app that only had migrations 1 and 2.
    const old = await openKeyed(join(dir, 'old.db'), 'd4'.repeat(32));
    const oldBackup = join(dir, 'old.plbackup');
    try {
      await migrate(old.executor, MIGRATIONS.slice(0, 2));
      // The seed as that app wrote it (today's seed needs the current schema).
      for (const [id, name] of [['cat_food', 'Food'], ['cat_housing', 'Housing']] as const) {
        await old.executor.run(
          `INSERT INTO categories (id, name, icon, color, type, is_default, created_at, updated_at)
           VALUES (?, ?, 'x', '#000000', 'expense', 1, ?, ?)`,
          [id, name, NOW, NOW],
        );
      }
      await old.executor.run(
        `INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, created_at, updated_at)
         VALUES ('old-1', 'expense', 5000, 'cat_food', '2025-06-01', 'manual', ?, ?)`,
        [NOW, NOW],
      );
      await writeEncryptedBackup(old.executor, files, {
        path: oldBackup,
        passphrase: PASSPHRASE,
        appVersion: '0.0.9',
        writtenAt: NOW,
      });
    } finally {
      await old.close();
    }

    const scratchPath = join(dir, 'restore-scratch.db');
    const summary = await restoreBackup(main.executor, files, {
      path: oldBackup,
      passphrase: PASSPHRASE,
      scratch: { path: scratchPath, keyHex: SCRATCH_KEY, opener },
    });
    expect(summary.schemaVersion).toBe(2);
    expect(await main.executor.getAll('SELECT id, sphere FROM transactions')).toEqual([
      { id: 'old-1', sphere: 'household' },
    ]);
    // Migration 005 ran on the copy: the seeded essentials are marked (D-52).
    expect(await main.executor.getAll('SELECT id, spend_class FROM categories ORDER BY id')).toEqual([
      { id: 'cat_food', spend_class: 'neutral' },
      { id: 'cat_housing', spend_class: 'essential' },
    ]);
    expect(await main.executor.getAll('SELECT count(*) AS n FROM receipts')).toEqual([{ n: 0 }]);
    // The migrated copy has the current schema, including tables migration 3 added.
    expect(await main.executor.getFirst('PRAGMA user_version')).toEqual({ user_version: MIGRATIONS.length });
    expect(existsSync(scratchPath)).toBe(false);
  });

  it('brings typed item lists back without counting them as receipts, also next to a backup from before them (D-271)', async () => {
    const before = (await write()).receiptCount;
    await main.executor.transaction(async (tx) => {
      await tx.run("INSERT INTO receipts (id, total_minor, ocr_status, typed, created_at, updated_at) VALUES ('ty-r', 700, 'completed', 1, ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, category_id, created_at) VALUES ('ty-1', 'ty-r', 1, 'Rice', 700, 'cat_household', ?)", [NOW]);
      await tx.run("INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, created_at, updated_at) VALUES ('ty-t', 'expense', 1000, 'cat_groceries', '2026-01-03', 'manual', ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO transaction_receipts (id, transaction_id, receipt_id, created_at, updated_at) VALUES ('ty-l', 'ty-t', 'ty-r', ?, ?)", [NOW, NOW]);
    });
    await files.remove(backupPath);
    expect((await write()).receiptCount).toBe(before);
    expect((await inspectBackup(main.executor, files, backupPath, PASSPHRASE)).receiptCount).toBe(before);
    const all = await fingerprint(main.executor);
    await main.executor.run("UPDATE receipt_items SET name = 'x' WHERE id = 'ty-1'");
    await restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE });
    expect(await fingerprint(main.executor)).toEqual(all);
    expect(await main.executor.getAll("SELECT category_id AS c, amount_minor AS v FROM category_spending WHERE transaction_id = 'ty-t' ORDER BY 1")).toEqual([
      { c: 'cat_groceries', v: 300 },
      { c: 'cat_household', v: 700 },
    ]);
  });

  it('refuses a short passphrase and an existing target file', async () => {
    await expectBackupError(write('short'), 'PASSPHRASE_INVALID');
    await expectBackupError(write(`x'${'ab'.repeat(32)}'`), 'PASSPHRASE_INVALID');
    writeFileSync(backupPath, 'keep me');
    await expectBackupError(write(), 'TARGET_EXISTS');
    expect(readFileSync(backupPath, 'utf8')).toBe('keep me');
  });

  it('fills in what a receipt entry counts under each category again after a restore (D-270)', async () => {
    await main.executor.transaction(async (tx) => {
      await tx.run("INSERT INTO receipts (id, total_minor, ocr_status, created_at, updated_at) VALUES ('ic-r', 1000, 'completed', ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, category_id, category_band, created_at) VALUES ('ic-1', 'ic-r', 1, 'a', 700, 'cat_groceries', 'sure', ?), ('ic-2', 'ic-r', 2, 'b', 300, 'cat_household', 'sure', ?)", [NOW, NOW]);
      await tx.run("INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, created_at, updated_at) VALUES ('ic-t', 'expense', 1000, 'cat_groceries', '2026-01-03', 'manual', ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO transaction_receipts (id, transaction_id, receipt_id, created_at, updated_at) VALUES ('ic-l', 'ic-t', 'ic-r', ?, ?)", [NOW, NOW]);
    });
    const parts = () => main.executor.getAll('SELECT transaction_id, category_id, amount_minor FROM entry_categories ORDER BY 1, 2');
    const before = await parts();
    expect(before).toEqual(expect.arrayContaining([{ transaction_id: 'ic-t', category_id: 'cat_household', amount_minor: 300 }]));
    await write();
    await main.executor.run("UPDATE receipt_items SET category_id = 'cat_food' WHERE receipt_id = 'ic-r'");
    expect(await parts()).not.toEqual(before);
    await restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE });
    expect(await parts()).toEqual(before);
    expect(await main.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('M4b: round-trips receipts, links, limits, groups and aliases, and keeps the device-only journal and AI switches', async () => {
    await main.executor.transaction(async (tx) => {
      await tx.run("INSERT INTO transaction_receipts (id, transaction_id, receipt_id, amount_minor, created_at, updated_at) VALUES ('m4-l1', 'a-t1', 'a-r1', 50000, ?, ?)", [NOW, NOW]);
      await tx.run("UPDATE receipt_items SET item_kind = 'rice_grains', category_source = 'user' WHERE id = 'a-ri1'");
      await tx.run("INSERT INTO category_groups (id, name, icon, is_default, sort_order, created_at, updated_at) VALUES ('grp_mine', 'আমার গ্রুপ', 'folder-outline', 0, 20, ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO budgets (id, scope, group_id, period, amount_minor, created_at, updated_at) VALUES ('m4-b1', 'group', 'grp_food', 'month', 900000, ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO budget_alerts (id, budget_id, period_from, level, fired_at) VALUES ('m4-al', 'm4-b1', '2026-12-01', 'close', ?)", [NOW]);
      await tx.run("INSERT INTO item_aliases (id, alias_key, category_id, item_kind, created_at, updated_at) VALUES ('m4-ia', 'chal 5kg', 'cat_groceries', 'rice_grains', ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO merchant_aliases (id, kind, value, merchant, merchant_key, created_at, updated_at) VALUES ('m4-ma', 'bin', '000111222', 'স্বপ্ন', 'স্বপ্ন', ?, ?)", [NOW, NOW]);
      await tx.run("INSERT INTO insight_dismissals (id, insight_key, dismissed_at) VALUES ('m4-d', 'idea:budget:cat_food', ?)", [NOW]);
    });
    await main.executor.run(`INSERT INTO workflow_runs (id, workflow_id, trigger, status, step_index, step_count, refs, started_at, updated_at) VALUES ('run-1', 'bills_check', 'app_open', 'done', 2, 2, '{}', ?, ?)`, [NOW, NOW]);
    await main.executor.run("INSERT INTO helper_stats (helper_id, day, runs) VALUES ('category_suggester', '2026-12-09', 3)");
    await main.executor.run(`INSERT INTO settings (key, value, updated_at) VALUES ('ai', ?, ?)`, [JSON.stringify({ helpersOn: false, helpers: {}, workflows: {}, batteryCutoff: 30, showPhoneDetails: true }), NOW]);
    const before = await fingerprint(main.executor);
    await write();

    // Change everything after the backup, on the ledger and on the device side.
    await main.executor.run("UPDATE budgets SET amount_minor = 1 WHERE id = 'm4-b1'");
    await main.executor.run("DELETE FROM transaction_receipts WHERE id = 'm4-l1'");
    await main.executor.run(`INSERT INTO workflow_runs (id, workflow_id, trigger, status, step_index, step_count, refs, started_at, updated_at) VALUES ('run-2', 'new_month', 'month_start', 'done', 2, 2, '{}', ?, ?)`, [NOW, NOW]);
    await main.executor.run(`UPDATE settings SET value = ? WHERE key = 'ai'`, [JSON.stringify({ helpersOn: true, helpers: {}, workflows: {}, batteryCutoff: 45, showPhoneDetails: false })]);

    const fresh = openSqlcipherDatabase(backupPath);
    await fresh.executor.exec(`PRAGMA key = '${PASSPHRASE}'`); // test only: fixed passphrase
    const fileRuns = await fresh.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM workflow_runs');
    const fileStats = await fresh.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM helper_stats');
    const fileAi = await fresh.executor.getFirst<{ n: number }>("SELECT count(*) AS n FROM settings WHERE key = 'ai'");
    await fresh.close();
    expect([fileRuns?.n, fileStats?.n, fileAi?.n]).toEqual([0, 0, 0]);

    await restoreBackup(main.executor, files, { path: backupPath, passphrase: PASSPHRASE });
    const after = await fingerprint(main.executor);
    // The ledger is exactly as backed up, except the device-only AI setting, which stays as it is now.
    // Settings rows are matched by key (their rowid moves when the device-only row is kept).
    const withoutAi = (rows: Record<string, unknown[]>) => ({
      ...rows,
      settings: (rows.settings as { key: string; row_id?: number }[] | undefined)?.filter((row) => row.key !== 'ai').map(({ row_id: _rowId, ...row }) => row),
    });
    expect(withoutAi(after)).toEqual(withoutAi(before));
    expect(await main.executor.getFirst("SELECT json_extract(value, '$.batteryCutoff') AS cutoff FROM settings WHERE key = 'ai'")).toEqual({ cutoff: 45 });
    expect(await main.executor.getAll('SELECT id FROM workflow_runs ORDER BY id')).toEqual([{ id: 'run-1' }, { id: 'run-2' }]);
    expect(await main.executor.getFirst('SELECT runs FROM helper_stats')).toEqual({ runs: 3 });
  });
});
