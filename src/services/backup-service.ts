import {
  inspectBackup,
  restoreBackup,
  summarizeLedger,
  writeEncryptedBackup,
  type BackupFiles,
  type BackupSummary,
  type LedgerSummary,
  type ScratchDatabaseOpener,
} from '@/db/backup';
import { BackupError } from '@/db/errors';
import { createExportRepository } from '@/db/repositories/export-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { checkNewPassphrase, type PassphraseProblem } from '@/domain/backup/passphrase';
import { toLocalDate } from '@/domain/date/local-date';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { buildTransactionsCsv, csvFileName, type CsvLabels } from '@/domain/export/transactions-csv';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/** Everything the service needs from the phone. The Expo implementation is `expo-backup-platform.ts`. */
export interface BackupPlatform {
  readonly files: BackupFiles;
  /** Plain path (no `file://`) for a new file in the app's private outbox folder. */
  outboxPath(name: string): string;
  /** Plain path for the scratch copy an older backup is migrated on. */
  scratchPath(): string;
  /**
   * Deletes everything in the outbox. Shared files stay there until the next backup, export or app start,
   * because some apps (Bluetooth, for example) keep reading a shared file after the share sheet closes.
   */
  clearOutbox(): Promise<void>;
  writeText(path: string, text: string): Promise<void>;
  /** Opens the system share sheet. Resolves when it closes. */
  share(path: string, kind: 'backup' | 'csv'): Promise<void>;
  /**
   * Lets the user choose a place on the phone and copies the file there. Resolves with the file's final
   * name, or null when the user cancelled. Null where the system has no such screen (iOS: the share sheet
   * offers "Save to Files").
   */
  readonly saveToPhone: ((path: string, name: string, kind: 'backup' | 'csv') => Promise<string | null>) | null;
  /** The system file picker; the chosen file is copied into private storage. Null when cancelled. */
  pickBackupFile(): Promise<PickedFile | null>;
  readonly scratchOpener: ScratchDatabaseOpener;
  /** 32 random bytes, hex: the key of the throwaway scratch database. */
  randomKeyHex(): Promise<string>;
  readonly appVersion: string;
}

export interface PickedFile {
  /** Plain path of the private copy. */
  readonly path: string;
  /** Display name as the picker reported it. */
  readonly name: string;
}

export type BackupResult =
  | { readonly status: 'shared'; readonly summary: BackupSummary }
  | { readonly status: 'saved'; readonly summary: BackupSummary; readonly fileName: string }
  /** The user left the "save as" screen: no backup was kept anywhere. */
  | { readonly status: 'cancelled' }
  | { readonly status: 'invalid_passphrase'; readonly problem: PassphraseProblem };

/** Where a new backup or CSV goes: a place on this phone, or another app through the share sheet. */
export type ExportTarget = 'phone' | 'share';

export type CsvResult =
  | { readonly status: 'shared'; readonly count: number }
  | { readonly status: 'saved'; readonly count: number; readonly fileName: string }
  | { readonly status: 'cancelled' };

export interface InspectResult {
  readonly backup: BackupSummary;
  readonly current: LedgerSummary;
}

export interface BackupService {
  /** False where only the share sheet is available. */
  readonly canSaveToPhone: boolean;
  /** Writes an encrypted backup, then saves it on the phone or opens the share sheet. Throws `BackupError` on failure. */
  createBackup(passphrase: string, confirmation: string, target: ExportTarget): Promise<BackupResult>;
  pickBackupFile(): Promise<PickedFile | null>;
  /** Opens and checks a picked file without changing anything. Throws `BackupError`. */
  inspect(file: PickedFile, passphrase: string): Promise<InspectResult>;
  /**
   * Replaces the ledger with the backup (one transaction; on failure nothing changes), then reloads
   * whatever the app caches from it. The picked copy is deleted either way.
   */
  restore(file: PickedFile, passphrase: string): Promise<BackupSummary>;
  /** Deletes a picked copy the user decided not to restore. */
  discard(file: PickedFile): Promise<void>;
  /**
   * Writes the transactions CSV, then saves it on the phone or opens the share sheet. `count` is the
   * number of rows. With a range (a report's period), only entries dated inside it are written.
   */
  exportCsv(labels: CsvLabels, categoryLabel: CategoryLabeler, target: ExportTarget, range?: DateRange): Promise<CsvResult>;
  currentLedger(): Promise<LedgerSummary>;
  /** Removes files a previous backup or export left in the outbox. Best effort. */
  sweep(): Promise<void>;
}

export type CategoryLabeler = (category: {
  readonly id: string | null;
  readonly name: string | null;
  readonly isDefault: boolean;
}) => string;

export interface BackupServiceDeps {
  readonly db: SqlExecutor;
  readonly platform: BackupPlatform;
  /** Reloads stores that hold ledger data (settings, undo offers) after a restore. */
  readonly afterRestore: () => Promise<void>;
  readonly clock?: Clock;
}

/** `pocketledger-2026-12-10-0930.plbackup`, local time, so the user can tell backups apart in Files. */
export function backupFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `pocketledger-${toLocalDate(now)}-${pad(now.getHours())}${pad(now.getMinutes())}.plbackup`;
}

export function createBackupService({ db, platform, afterRestore, clock = systemClock }: BackupServiceDeps): BackupService {
  const sweep = async () => {
    try {
      await platform.clearOutbox();
    } catch {
      // Best effort: an old file in private storage must not block a new backup.
    }
  };

  const saveToPhone = async (path: string, name: string, kind: 'backup' | 'csv') => {
    try {
      if (platform.saveToPhone === null) throw new Error('Saving to the phone is not available');
      return await platform.saveToPhone(path, name, kind);
    } catch (cause) {
      throw new BackupError('SAVE_FAILED', 'The file could not be saved on the phone', { cause });
    } finally {
      // Unlike a shared file, nothing reads the private copy after this.
      await sweep();
    }
  };

  return {
    canSaveToPhone: platform.saveToPhone !== null,

    async createBackup(passphrase, confirmation, target) {
      const problem = checkNewPassphrase(passphrase, confirmation);
      if (problem !== null) return { status: 'invalid_passphrase', problem };
      await sweep();
      const now = clock();
      const name = backupFileName(now);
      const path = platform.outboxPath(name);
      const summary = await writeEncryptedBackup(db, platform.files, {
        path,
        passphrase,
        appVersion: platform.appVersion,
        writtenAt: toUtcTimestamp(now),
      });
      if (target === 'phone') {
        const fileName = await saveToPhone(path, name, 'backup');
        return fileName === null ? { status: 'cancelled' } : { status: 'saved', summary, fileName };
      }
      try {
        await platform.share(path, 'backup');
      } catch (cause) {
        throw new BackupError('EXPORT_FAILED', 'The share sheet could not be opened', { cause });
      }
      return { status: 'shared', summary };
    },

    pickBackupFile: () => platform.pickBackupFile(),

    async inspect(file, passphrase) {
      const backup = await inspectBackup(db, platform.files, file.path, passphrase);
      return { backup, current: await summarizeLedger(db) };
    },

    async restore(file, passphrase) {
      const scratchPath = platform.scratchPath();
      try {
        const summary = await restoreBackup(db, platform.files, {
          path: file.path,
          passphrase,
          scratch: { path: scratchPath, keyHex: await platform.randomKeyHex(), opener: platform.scratchOpener },
        });
        try {
          await afterRestore();
        } catch {
          // The ledger is already replaced; a reload that fails here must not be reported as a failed
          // restore. Screens reload on focus and settings fall back to their defaults until the next start.
        }
        return summary;
      } finally {
        await platform.files.remove(file.path).catch(() => undefined);
        await platform.files.remove(scratchPath).catch(() => undefined);
      }
    },

    async discard(file) {
      await platform.files.remove(file.path).catch(() => undefined);
    },

    async exportCsv(labels, categoryLabel, target, range) {
      await sweep();
      const rows = await createExportRepository(db).listTransactions(range);
      const csv = buildTransactionsCsv(
        rows.map((row) => ({
          ...row,
          categoryLabel: categoryLabel(row.category),
          categoryAmounts: row.parts.map((part) => ({ label: categoryLabel(part.category), amountMinor: part.amountMinor })),
        })),
        labels,
      );
      const name = csvFileName(toLocalDate(clock()), range);
      const path = platform.outboxPath(name);
      await platform.writeText(path, csv);
      if (target === 'phone') {
        const fileName = await saveToPhone(path, name, 'csv');
        return fileName === null ? { status: 'cancelled' } : { status: 'saved', count: rows.length, fileName };
      }
      await platform.share(path, 'csv');
      return { status: 'shared', count: rows.length };
    },

    currentLedger: () => summarizeLedger(db),
    sweep,
  };
}
