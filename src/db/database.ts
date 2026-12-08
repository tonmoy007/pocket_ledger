import * as Crypto from 'expo-crypto';
import { File, FileMode } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync } from 'expo-sqlite';

import { systemClock, type Clock } from '@/utils/clock';

import { configureConnection, initializeSchema } from './bootstrap';
import {
  applyDatabaseKey,
  getOrCreateDatabaseKey,
  verifyFileEncrypted,
  type EncryptionStatus,
  type KeyStore,
} from './encryption';
import { createExpoSqliteExecutor } from './expo-sqlite-executor';
import type { SqlExecutor } from './sql-executor';

export const DATABASE_NAME = 'pocketledger.db';
const DATABASE_KEY_ID = 'pocketledger.db-key.v1';

const secureStoreOptions: SecureStore.SecureStoreOptions = {
  // Never synced to iCloud Keychain or migrated to another device.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const secureKeyStore: KeyStore = {
  get: () => SecureStore.getItemAsync(DATABASE_KEY_ID, secureStoreOptions),
  set: (value) => SecureStore.setItemAsync(DATABASE_KEY_ID, value, secureStoreOptions),
};

export interface AppDatabase {
  readonly executor: SqlExecutor;
  readonly encryption: EncryptionStatus;
  readonly schemaVersion: number;
  close(): Promise<void>;
}

async function readFileHeader(path: string, byteCount: number): Promise<Uint8Array> {
  const file = new File(path.startsWith('file://') ? path : `file://${path}`);
  if (!file.exists) {
    return new Uint8Array(0);
  }
  const handle = file.open(FileMode.ReadOnly);
  try {
    return await handle.readBytes(byteCount);
  } finally {
    handle.close();
  }
}

/**
 * Opens the encrypted ledger database. Order matters: the SQLCipher key must be
 * applied before any other statement. Fails closed — there is no plaintext fallback.
 */
export async function openAppDatabase(clock: Clock = systemClock): Promise<AppDatabase> {
  const native = await openDatabaseAsync(DATABASE_NAME);
  const executor = createExpoSqliteExecutor(native);
  try {
    const key = await getOrCreateDatabaseKey(secureKeyStore, Crypto.getRandomBytesAsync);
    await applyDatabaseKey(executor, key);
    await executor.exec('PRAGMA journal_mode = WAL');
    await configureConnection(executor);
    const { migration } = await initializeSchema(executor, clock);
    // Flush WAL into the main file so the on-disk header check reflects real content.
    await executor.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const encryption = await verifyFileEncrypted((count) => readFileHeader(native.databasePath, count));

    return {
      executor,
      encryption,
      schemaVersion: migration.toVersion,
      close: () => native.closeAsync(),
    };
  } catch (error) {
    await native.closeAsync().catch(() => undefined);
    throw error;
  }
}
