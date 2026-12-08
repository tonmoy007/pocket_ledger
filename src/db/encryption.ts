import { DatabaseInitError } from './errors';
import type { SqlExecutor } from './sql-executor';

export interface KeyStore {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
}

export type RandomBytes = (byteCount: number) => Promise<Uint8Array>;

export type FileHeaderReader = (byteCount: number) => Promise<Uint8Array>;

export type EncryptionStatus = 'verified' | 'unverified';

const KEY_BYTES = 32;
const KEY_PATTERN = /^[0-9a-f]{64}$/;
/** "SQLite format 3\0" — the header of every plaintext SQLite database file. */
const PLAINTEXT_HEADER = [
  0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00,
] as const;

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function isValidKeyHex(value: string): boolean {
  return KEY_PATTERN.test(value);
}

/**
 * Returns the stored raw database key, creating one on first launch.
 * A stored key that is malformed is an error: replacing it would make any
 * existing encrypted database permanently unreadable.
 */
export async function getOrCreateDatabaseKey(store: KeyStore, randomBytes: RandomBytes): Promise<string> {
  let existing: string | null;
  try {
    existing = await store.get();
  } catch (cause) {
    throw new DatabaseInitError('KEY_STORE_UNAVAILABLE', 'Secure key storage could not be read', { cause });
  }

  if (existing !== null) {
    if (!isValidKeyHex(existing)) {
      throw new DatabaseInitError('KEY_INVALID', 'Stored database key has an invalid format');
    }
    return existing;
  }

  const bytes = await randomBytes(KEY_BYTES);
  if (bytes.length !== KEY_BYTES) {
    throw new DatabaseInitError('KEY_INVALID', 'Random source returned an unexpected key length');
  }
  const created = bytesToHex(bytes);

  try {
    await store.set(created);
    const readBack = await store.get();
    if (readBack !== created) {
      throw new Error('Key read-back mismatch');
    }
  } catch (cause) {
    throw new DatabaseInitError('KEY_STORE_UNAVAILABLE', 'Secure key storage could not persist the key', {
      cause,
    });
  }
  return created;
}

/**
 * Keys the connection with SQLCipher. Must run before any other statement.
 * Refuses to continue when SQLCipher is not compiled into the binary, because
 * `PRAGMA key` would then be silently ignored and data stored in plaintext.
 */
export async function applyDatabaseKey(db: SqlExecutor, keyHex: string): Promise<void> {
  let cipherVersion: string | undefined;
  try {
    const row = await db.getFirst<{ cipher_version: string }>('PRAGMA cipher_version');
    cipherVersion = row?.cipher_version;
  } catch (cause) {
    throw new DatabaseInitError('CIPHER_UNAVAILABLE', 'SQLCipher is not available in this build', { cause });
  }
  if (!cipherVersion) {
    throw new DatabaseInitError('CIPHER_UNAVAILABLE', 'SQLCipher is not available in this build');
  }
  if (!isValidKeyHex(keyHex)) {
    throw new DatabaseInitError('KEY_INVALID', 'Database key has an invalid format');
  }

  try {
    // Safe interpolation: keyHex is validated as exactly 64 lowercase hex characters.
    await db.exec(`PRAGMA key = "x'${keyHex}'"`);
  } catch {
    // Cause deliberately dropped: driver messages could echo the statement and leak key material.
    throw new DatabaseInitError('KEY_REJECTED', 'Database key could not be applied');
  }

  try {
    await db.getFirst<{ n: number }>('SELECT count(*) AS n FROM sqlite_master');
  } catch (cause) {
    throw new DatabaseInitError('KEY_REJECTED', 'Database could not be decrypted with the stored key', {
      cause,
    });
  }
}

/**
 * Verifies the database file on disk is not a plaintext SQLite file.
 * A file shorter than the header cannot be verified; a plaintext header is rejected.
 */
export async function verifyFileEncrypted(readHeader: FileHeaderReader): Promise<EncryptionStatus> {
  const header = await readHeader(PLAINTEXT_HEADER.length);
  if (header.length < PLAINTEXT_HEADER.length) {
    return 'unverified';
  }
  if (PLAINTEXT_HEADER.every((byte, index) => header[index] === byte)) {
    throw new DatabaseInitError('PLAINTEXT_DETECTED', 'Database file is not encrypted');
  }
  return 'verified';
}
