import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { openDatabaseAsync } from 'expo-sqlite';

import type { BackupFiles, ScratchDatabaseOpener } from '@/db/backup';
import { configureConnection } from '@/db/bootstrap';
import { applyDatabaseKey } from '@/db/encryption';
import { createExpoSqliteExecutor } from '@/db/expo-sqlite-executor';

import type { BackupPlatform, PickedFile } from './backup-service';
import { documentSaver, type DocumentSaver } from './document-saver';

/**
 * Device side of backup, restore and CSV export. Every file lives in the app's private cache:
 * `backup-outbox/` holds what the share sheet hands out, `backup-inbox/` the copy of a picked
 * backup and the scratch database an older backup is migrated on. SQLite takes plain paths,
 * expo-file-system takes `file://` URIs; the two helpers below convert.
 */
const OUTBOX = 'backup-outbox';
const INBOX = 'backup-inbox';
export const BACKUP_CACHE_FOLDERS = [OUTBOX, INBOX] as const;
const PICKED_NAME = 'picked.plbackup';
const SCRATCH_NAME = 'restore-scratch.db';
const SIDE_FILES = ['', '-journal', '-wal', '-shm'];

export function toPlainPath(uri: string): string {
  return decodeURI(uri.replace(/^file:\/\//, '')).replace(/\/+$/, '');
}

function toFile(path: string): File {
  return new File(`file://${encodeURI(path)}`);
}

function directory(name: string): Directory {
  const dir = new Directory(Paths.cache, name);
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

const files: BackupFiles = {
  async sizeOf(path) {
    const file = toFile(path);
    return file.exists ? file.size : null;
  },
  async remove(path) {
    for (const suffix of SIDE_FILES) {
      const file = toFile(`${path}${suffix}`);
      if (file.exists) file.delete();
    }
  },
};

const scratchOpener: ScratchDatabaseOpener = {
  async open(path, keyHex) {
    const slash = path.lastIndexOf('/');
    const native = await openDatabaseAsync(path.slice(slash + 1), undefined, path.slice(0, slash));
    const executor = createExpoSqliteExecutor(native);
    try {
      await applyDatabaseKey(executor, keyHex);
      await configureConnection(executor);
    } catch (error) {
      await native.closeAsync().catch(() => undefined);
      throw error;
    }
    return { executor, close: () => native.closeAsync() };
  },
};

const SHARE_TYPES = {
  backup: { mimeType: 'application/octet-stream', UTI: 'public.data' },
  csv: { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' },
} as const;

const saveWith = (saver: DocumentSaver) => async (path: string, name: string, kind: keyof typeof SHARE_TYPES) =>
  (await saver.saveCopy(path, name, SHARE_TYPES[kind].mimeType))?.name ?? null;

export const expoBackupPlatform: BackupPlatform = {
  files,
  outboxPath: (name) => `${toPlainPath(directory(OUTBOX).uri)}/${name}`,
  scratchPath: () => `${toPlainPath(directory(INBOX).uri)}/${SCRATCH_NAME}`,

  async clearOutbox() {
    const dir = new Directory(Paths.cache, OUTBOX);
    if (dir.exists) dir.delete();
  },

  async writeText(path, text) {
    const file = toFile(path);
    if (file.exists) file.delete();
    file.create();
    await file.write(text);
  },

  async share(path, kind) {
    if (!(await Sharing.isAvailableAsync())) {
      throw new Error('Sharing is not available on this device');
    }
    await Sharing.shareAsync(toFile(path).uri, SHARE_TYPES[kind]);
  },

  saveToPhone: documentSaver === null ? null : saveWith(documentSaver),

  async pickBackupFile(): Promise<PickedFile | null> {
    const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
    if (picked.canceled) return null;
    const source = picked.result;
    const target = new File(directory(INBOX), PICKED_NAME);
    if (target.exists) target.delete();
    await source.copy(target);
    return { path: toPlainPath(target.uri), name: source.name };
  },

  scratchOpener,

  async randomKeyHex() {
    const bytes = await Crypto.getRandomBytesAsync(32);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  },

  appVersion: Constants.expoConfig?.version ?? '0.0.0',
};
