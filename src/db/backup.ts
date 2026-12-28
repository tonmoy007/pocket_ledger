import { normalizePassphrase, MIN_PASSPHRASE_LENGTH } from '@/domain/backup/passphrase';
import { currencyCodeSchema, DEFAULT_CURRENCY, type CurrencyCode } from '@/domain/money/currency';

import {
  BACKED_UP_TABLES,
  DEVICE_ONLY_SETTING_KEYS,
  isBackedUpTable,
  isExcludedTable,
} from './backup-tables';
import { BackupError } from './errors';
import { getSchemaVersion, migrate } from './migrate';
import { MIGRATIONS } from './migrations';
import { ledgerCurrencySql } from './repositories/ledger-currency';
import type { SqlExecutor } from './sql-executor';

/**
 * Passphrase-encrypted backup and restore (SRS §16.4), built on SQLCipher:
 *
 * - Backup: ATTACH a new file keyed with the passphrase, then `sqlcipher_export`
 *   copies the whole ledger into it. SQLCipher 4 derives the page key with
 *   PBKDF2-HMAC-SHA512 (256,000 iterations, random salt in the file) and
 *   authenticates every page with HMAC-SHA512, so the file is encrypted and
 *   tamper-evident without any crypto code of our own.
 * - Restore: ATTACH the file with the passphrase, validate it, then replace every
 *   ledger table inside one transaction on the keyed main connection.
 *
 * Everything runs on the app's single keyed connection; ATTACH is how a second file
 * is reached without a second connection (see AGENTS.md on withExclusiveTransactionAsync).
 * The passphrase is always a bound parameter, never part of the SQL text.
 */

/** Bumped only if the backup file layout changes in a way older apps cannot read. */
export const BACKUP_FORMAT_VERSION = 1;
/** Present only in backup files; it tells a backup apart from any other SQLCipher file. */
export const BACKUP_META_TABLE = 'pocketledger_backup';

const BACKUP_SCHEMA = 'pl_backup';
const SCRATCH_SCHEMA = 'pl_scratch';
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
/** SQLCipher reads a key of this form as a raw key and skips the KDF. */
const RAW_KEY_FORM = /^x'[0-9a-f]*'$/i;

/** File access the backup code needs. Paths are plain filesystem paths, not file:// URIs. */
export interface BackupFiles {
  /** Size in bytes, or null when there is no file. */
  sizeOf(path: string): Promise<number | null>;
  /** Deletes the file and any SQLite side files. No error when it does not exist. */
  remove(path: string): Promise<void>;
}

export interface BackupWriteOptions {
  readonly path: string;
  readonly passphrase: string;
  readonly appVersion: string;
  readonly writtenAt: string;
}

export interface BackupSummary {
  readonly formatVersion: number;
  readonly schemaVersion: number;
  readonly appVersion: string;
  readonly writtenAt: string;
  /** Not deleted transactions, as the user would count them. */
  readonly transactionCount: number;
  readonly firstDate: string | null;
  readonly lastDate: string | null;
  /** Not deleted receipts. Their photos are not in the file (Phase 1). */
  readonly receiptCount: number;
  /** The currency its amounts are in (D-206). */
  readonly currency: CurrencyCode;
}

/** Backups from before this schema have no `receipts.typed` (D-271). */
const TYPED_LISTS_SINCE = 17;

/** A separate keyed connection, used only to migrate an older backup on a scratch copy. */
export interface ScratchDatabaseOpener {
  open(path: string, keyHex: string): Promise<{ executor: SqlExecutor; close(): Promise<void> }>;
}

export interface RestoreOptions {
  readonly path: string;
  readonly passphrase: string;
  /** Needed only when the backup's schema is older than the app's. */
  readonly scratch?: {
    readonly path: string;
    readonly keyHex: string;
    readonly opener: ScratchDatabaseOpener;
  };
}

function backupKey(passphrase: string): string {
  const normalized = normalizePassphrase(passphrase);
  if ([...normalized].length < MIN_PASSPHRASE_LENGTH || RAW_KEY_FORM.test(normalized)) {
    throw new BackupError('PASSPHRASE_INVALID', 'Passphrase does not meet the backup rules');
  }
  return normalized;
}

function rawKey(keyHex: string): string {
  if (!/^[0-9a-f]{64}$/.test(keyHex)) {
    throw new BackupError('RESTORE_FAILED', 'Scratch key has an invalid format');
  }
  return `x'${keyHex}'`;
}

async function attach(db: SqlExecutor, path: string, schema: string, key: string): Promise<void> {
  try {
    await db.run(`ATTACH DATABASE ? AS ${schema} KEY ?`, [path, key]);
    // ATTACH reads page 1 lazily on some paths; force it so a wrong key fails here.
    await db.getFirst(`SELECT count(*) AS n FROM ${schema}.sqlite_master`);
  } catch {
    await detach(db, schema);
    // Cause dropped on purpose: driver messages must never be able to echo key material.
    throw new BackupError('CANNOT_OPEN', 'The passphrase is wrong or the file is damaged');
  }
}

async function detach(db: SqlExecutor, schema: string): Promise<void> {
  await db.exec(`DETACH DATABASE ${schema}`).catch(() => undefined);
}

async function listTables(db: SqlExecutor, schema: string): Promise<string[]> {
  const rows = await db.getAll<{ name: string }>(
    `SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name`,
  );
  return rows.map((row) => row.name);
}

async function countRows(db: SqlExecutor, schema: string, table: string): Promise<number> {
  const row = await db.getFirst<{ n: number }>(`SELECT count(*) AS n FROM ${schema}."${table}"`);
  return row?.n ?? 0;
}

/** Settings rows that travel with the ledger: every key but the device-only ones. */
const SETTINGS_FILTER = 'key NOT IN (SELECT value FROM json_each(?))';
const DEVICE_ONLY_JSON = JSON.stringify(DEVICE_ONLY_SETTING_KEYS);

/** Rows of a backed-up table that a backup carries. */
async function countLedgerRows(db: SqlExecutor, schema: string, table: string): Promise<number> {
  if (table !== 'settings') return countRows(db, schema, table);
  const row = await db.getFirst<{ n: number }>(
    `SELECT count(*) AS n FROM ${schema}.settings WHERE ${SETTINGS_FILTER}`,
    [DEVICE_ONLY_JSON],
  );
  return row?.n ?? 0;
}

/** Fails closed when the schema has a table that is in neither backup list (D-54). */
function assertClassified(tables: readonly string[]): void {
  for (const table of tables) {
    if (!isBackedUpTable(table) && !isExcludedTable(table)) {
      throw new BackupError('SCHEMA_MISMATCH', 'A table is neither backed up nor excluded');
    }
  }
}

function assertIdentifier(name: string): void {
  if (!IDENTIFIER.test(name)) {
    throw new BackupError('SCHEMA_MISMATCH', 'Unexpected table or column name');
  }
}

/**
 * Writes the whole ledger to a new passphrase-encrypted file at `path`.
 * On any failure the partial file is removed and nothing in the ledger changes.
 */
export async function writeEncryptedBackup(
  db: SqlExecutor,
  files: BackupFiles,
  options: BackupWriteOptions,
): Promise<BackupSummary> {
  const key = backupKey(options.passphrase);
  if ((await files.sizeOf(options.path)) !== null) {
    throw new BackupError('TARGET_EXISTS', 'A file already exists at the backup path');
  }
  const schemaVersion = await getSchemaVersion(db);

  try {
    await attach(db, options.path, BACKUP_SCHEMA, key);
  } catch (cause) {
    await files.remove(options.path);
    throw new BackupError('EXPORT_FAILED', 'The backup file could not be created', { cause });
  }

  try {
    // One transaction: the export sees one snapshot of the ledger, and the row-count
    // check below compares against that same snapshot.
    await db.transaction(async (tx) => {
      await tx.getFirst(`SELECT sqlcipher_export('${BACKUP_SCHEMA}')`);
      // sqlcipher_export does not copy user_version. Safe interpolation: a validated safe integer.
      await tx.exec(`PRAGMA ${BACKUP_SCHEMA}.user_version = ${schemaVersion}`);
      await tx.exec(
        `CREATE TABLE ${BACKUP_SCHEMA}.${BACKUP_META_TABLE} (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT`,
      );
      const meta: [string, string][] = [
        ['format_version', String(BACKUP_FORMAT_VERSION)],
        ['schema_version', String(schemaVersion)],
        ['app_version', options.appVersion],
        ['written_at', options.writtenAt],
      ];
      for (const [k, v] of meta) {
        await tx.run(`INSERT INTO ${BACKUP_SCHEMA}.${BACKUP_META_TABLE} (key, value) VALUES (?, ?)`, [k, v]);
      }
      const tables = await listTables(tx, 'main');
      assertClassified(tables);
      // Device-only data stays on this phone (D-54). Settings first: their triggers touch ledger_state.
      await tx.run(`DELETE FROM ${BACKUP_SCHEMA}.settings WHERE NOT (${SETTINGS_FILTER})`, [DEVICE_ONLY_JSON]);
      for (const table of tables.filter(isExcludedTable)) {
        await tx.run(`DELETE FROM ${BACKUP_SCHEMA}."${table}"`);
      }
      for (const table of tables.filter(isBackedUpTable)) {
        assertIdentifier(table);
        if ((await countLedgerRows(tx, 'main', table)) !== (await countRows(tx, BACKUP_SCHEMA, table))) {
          throw new BackupError('EXPORT_FAILED', 'Backup row counts do not match the ledger');
        }
      }
    });
    return await readSummary(db, BACKUP_SCHEMA);
  } catch (cause) {
    await detach(db, BACKUP_SCHEMA);
    await files.remove(options.path);
    if (cause instanceof BackupError) throw cause;
    throw new BackupError('EXPORT_FAILED', 'The backup could not be written', { cause });
  } finally {
    await detach(db, BACKUP_SCHEMA);
  }
}

async function readSummary(db: SqlExecutor, schema: typeof BACKUP_SCHEMA): Promise<BackupSummary> {
  let metaRows: { key: string; value: string }[];
  try {
    metaRows = await db.getAll(`SELECT key, value FROM ${schema}.${BACKUP_META_TABLE}`);
  } catch {
    throw new BackupError('NOT_A_BACKUP', 'The file is not a PocketLedger backup');
  }
  const meta = new Map(metaRows.map((row) => [row.key, row.value]));
  const formatVersion = Number(meta.get('format_version'));
  const schemaVersion = Number(meta.get('schema_version'));
  if (!Number.isSafeInteger(formatVersion) || !Number.isSafeInteger(schemaVersion)) {
    throw new BackupError('NOT_A_BACKUP', 'The backup has no valid version information');
  }
  let totals: { n: number; first: string | null; last: string | null; receipts: number; currency: string } | null;
  try {
    totals = await db.getFirst(
      `SELECT count(*) AS n, min(transaction_date) AS first, max(transaction_date) AS last,
              (SELECT count(*) FROM ${schema}.receipts WHERE deleted_at IS NULL${schemaVersion >= TYPED_LISTS_SINCE ? ' AND typed = 0' : ''}) AS receipts,
              ${ledgerCurrencySql(schema)} AS currency
         FROM ${schema}.transactions WHERE deleted_at IS NULL`,
    );
  } catch {
    throw new BackupError('NOT_A_BACKUP', 'The file is not a PocketLedger backup');
  }
  return {
    formatVersion,
    schemaVersion,
    appVersion: meta.get('app_version') ?? '',
    writtenAt: meta.get('written_at') ?? '',
    transactionCount: totals?.n ?? 0,
    firstDate: totals?.first ?? null,
    lastDate: totals?.last ?? null,
    receiptCount: totals?.receipts ?? 0,
    currency: currencyCodeSchema.catch(DEFAULT_CURRENCY.code).parse(totals?.currency),
  };
}

/** Every check SRS §16.4 asks for before anything changes. The file must already be attached. */
async function validateAttached(db: SqlExecutor, schema: typeof BACKUP_SCHEMA): Promise<BackupSummary> {
  let hmacFailures: unknown[];
  try {
    hmacFailures = await db.getAll(`PRAGMA ${schema}.cipher_integrity_check`);
  } catch {
    throw new BackupError('TAMPERED', 'The backup file has been changed or damaged');
  }
  if (hmacFailures.length > 0) {
    throw new BackupError('TAMPERED', 'The backup file has been changed or damaged');
  }

  let integrity: { integrity_check: string }[];
  try {
    integrity = await db.getAll(`PRAGMA ${schema}.integrity_check`);
  } catch {
    throw new BackupError('CORRUPT', 'The backup file is damaged');
  }
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
    throw new BackupError('CORRUPT', 'The backup file is damaged');
  }

  const summary = await readSummary(db, schema);
  if (summary.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new BackupError('SCHEMA_TOO_NEW', 'The backup was written by a newer version of the app');
  }
  const fileVersion = await db.getFirst<{ user_version: number }>(`PRAGMA ${schema}.user_version`);
  if (fileVersion?.user_version !== summary.schemaVersion) {
    throw new BackupError('NOT_A_BACKUP', 'The backup version information is inconsistent');
  }
  if (summary.schemaVersion > MIGRATIONS.length) {
    throw new BackupError('SCHEMA_TOO_NEW', 'The backup was written by a newer version of the app');
  }

  const violations = await db.getAll(`PRAGMA ${schema}.foreign_key_check`);
  if (violations.length > 0) {
    throw new BackupError('FOREIGN_KEYS', 'The backup has inconsistent references');
  }
  return summary;
}

/**
 * Opens and validates a backup without changing anything, so the user can be shown
 * what it holds before confirming (SRS §16.4).
 */
export async function inspectBackup(
  db: SqlExecutor,
  files: BackupFiles,
  path: string,
  passphrase: string,
): Promise<BackupSummary> {
  const size = await files.sizeOf(path);
  if (size === null || size === 0) {
    throw new BackupError('FILE_MISSING', 'The backup file is missing or empty');
  }
  await attach(db, path, BACKUP_SCHEMA, normalizePassphrase(passphrase));
  try {
    return await validateAttached(db, BACKUP_SCHEMA);
  } finally {
    await detach(db, BACKUP_SCHEMA);
  }
}

/** Backed-up tables, parents before children, with their column lists. */
async function planCopy(db: SqlExecutor, source: string): Promise<{ table: string; columns: string[] }[]> {
  const mainTables = await listTables(db, 'main');
  assertClassified(mainTables);
  const sourceTables = (await listTables(db, source)).filter((name) => name !== BACKUP_META_TABLE);
  // The source may lack an excluded table (an older schema) but must hold every ledger table and nothing unknown.
  assertClassified(sourceTables);
  const ledgerTables = mainTables.filter(isBackedUpTable);
  if (
    ledgerTables.length !== BACKED_UP_TABLES.length ||
    ledgerTables.join(',') !== sourceTables.filter(isBackedUpTable).join(',')
  ) {
    throw new BackupError('SCHEMA_MISMATCH', 'The backup tables do not match this version of the app');
  }

  const columns = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  for (const table of ledgerTables) {
    assertIdentifier(table);
    const mainColumns = (await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?, ?)', [table, 'main']))
      .map((row) => row.name)
      .sort();
    const sourceColumns = (await db.getAll<{ name: string }>('SELECT name FROM pragma_table_info(?, ?)', [table, source]))
      .map((row) => row.name)
      .sort();
    if (mainColumns.join(',') !== sourceColumns.join(',')) {
      throw new BackupError('SCHEMA_MISMATCH', 'The backup columns do not match this version of the app');
    }
    mainColumns.forEach(assertIdentifier);
    columns.set(table, mainColumns);
    const fks = await db.getAll<{ table: string }>('SELECT "table" FROM pragma_foreign_key_list(?, ?)', [table, 'main']);
    parents.set(
      table,
      fks.map((fk) => fk.table).filter((parent) => parent !== table),
    );
  }

  // Parents first. ON DELETE RESTRICT is checked at once even with deferred foreign keys,
  // so the delete pass (the reverse of this order) must remove children first.
  const ordered: string[] = [];
  const visiting = new Set<string>();
  const visit = (table: string) => {
    if (ordered.includes(table)) return;
    if (visiting.has(table)) throw new BackupError('SCHEMA_MISMATCH', 'Circular table references');
    visiting.add(table);
    for (const parent of parents.get(table) ?? []) visit(parent);
    visiting.delete(table);
    ordered.push(table);
  };
  ledgerTables.forEach(visit);
  return ordered.map((table) => ({ table, columns: columns.get(table) ?? [] }));
}

async function replaceLedger(db: SqlExecutor, source: string): Promise<void> {
  const plan = await planCopy(db, source);
  await db.transaction(async (tx) => {
    await tx.exec('PRAGMA defer_foreign_keys = ON');
    for (const { table } of [...plan].reverse()) {
      if (table === 'settings') {
        await tx.run(`DELETE FROM main.settings WHERE ${SETTINGS_FILTER}`, [DEVICE_ONLY_JSON]);
      } else {
        await tx.run(`DELETE FROM main."${table}"`);
      }
    }
    for (const { table, columns } of plan) {
      const list = columns.map((column) => `"${column}"`).join(', ');
      if (table === 'settings') {
        await tx.run(
          `INSERT INTO main.settings (${list}) SELECT ${list} FROM ${source}.settings WHERE ${SETTINGS_FILTER}`,
          [DEVICE_ONLY_JSON],
        );
      } else {
        // rowid is kept too: undo orders action_logs by it.
        await tx.run(
          `INSERT INTO main."${table}" (rowid, ${list}) SELECT rowid, ${list} FROM ${source}."${table}" ORDER BY rowid`,
        );
      }
    }
    if ((await tx.getAll('PRAGMA main.foreign_key_check')).length > 0) {
      throw new BackupError('FOREIGN_KEYS', 'The restored ledger has inconsistent references');
    }
    for (const { table } of plan) {
      if ((await countLedgerRows(tx, 'main', table)) !== (await countLedgerRows(tx, source, table))) {
        throw new BackupError('RESTORE_FAILED', 'Restored row counts do not match the backup');
      }
    }
  });
}

/**
 * Replaces the whole ledger with the backup's contents. Validation happens first;
 * the replacement is one transaction, so on any failure the ledger stays as it was.
 * A backup from an older schema is copied to a scratch file and migrated there first.
 */
export async function restoreBackup(
  db: SqlExecutor,
  files: BackupFiles,
  options: RestoreOptions,
): Promise<BackupSummary> {
  const size = await files.sizeOf(options.path);
  if (size === null || size === 0) {
    throw new BackupError('FILE_MISSING', 'The backup file is missing or empty');
  }
  const currentVersion = await getSchemaVersion(db);
  const { scratch } = options;

  await attach(db, options.path, BACKUP_SCHEMA, normalizePassphrase(options.passphrase));
  let summary: BackupSummary;
  try {
    summary = await validateAttached(db, BACKUP_SCHEMA);
    if (summary.schemaVersion === currentVersion) {
      await wrapRestore(() => replaceLedger(db, BACKUP_SCHEMA));
      return summary;
    }
    if (summary.schemaVersion > currentVersion) {
      throw new BackupError('SCHEMA_TOO_NEW', 'The backup was written by a newer version of the app');
    }
    if (!scratch) {
      throw new BackupError('RESTORE_FAILED', 'An older backup needs a scratch database to migrate');
    }
    await files.remove(scratch.path);
    await attach(db, scratch.path, SCRATCH_SCHEMA, rawKey(scratch.keyHex));
    try {
      await db.getFirst(`SELECT sqlcipher_export('${SCRATCH_SCHEMA}', '${BACKUP_SCHEMA}')`);
      await db.exec(`PRAGMA ${SCRATCH_SCHEMA}.user_version = ${summary.schemaVersion}`);
    } finally {
      await detach(db, SCRATCH_SCHEMA);
    }
  } finally {
    await detach(db, BACKUP_SCHEMA);
  }

  try {
    const connection = await scratch.opener.open(scratch.path, scratch.keyHex);
    try {
      await migrate(connection.executor);
    } finally {
      await connection.close();
    }
    await attach(db, scratch.path, SCRATCH_SCHEMA, rawKey(scratch.keyHex));
    try {
      await wrapRestore(() => replaceLedger(db, SCRATCH_SCHEMA));
    } finally {
      await detach(db, SCRATCH_SCHEMA);
    }
    return summary;
  } finally {
    await files.remove(scratch.path);
  }
}

async function wrapRestore(task: () => Promise<void>): Promise<void> {
  try {
    await task();
  } catch (cause) {
    if (cause instanceof BackupError) throw cause;
    throw new BackupError('RESTORE_FAILED', 'The backup could not be restored', { cause });
  }
}

export interface LedgerSummary {
  readonly transactionCount: number;
  readonly firstDate: string | null;
  readonly lastDate: string | null;
  readonly receiptCount: number;
}

/** What the current ledger holds, shown next to a backup's summary before a restore replaces it. */
export async function summarizeLedger(db: SqlExecutor): Promise<LedgerSummary> {
  const row = await db.getFirst<{ n: number; first: string | null; last: string | null; receipts: number }>(
    `SELECT count(*) AS n, min(transaction_date) AS first, max(transaction_date) AS last,
            (SELECT count(*) FROM receipts WHERE deleted_at IS NULL AND typed = 0) AS receipts
       FROM transactions WHERE deleted_at IS NULL`,
  );
  return {
    transactionCount: row?.n ?? 0,
    firstDate: row?.first ?? null,
    lastDate: row?.last ?? null,
    receiptCount: row?.receipts ?? 0,
  };
}
