export type DatabaseErrorCode =
  | 'CIPHER_UNAVAILABLE'
  | 'KEY_STORE_UNAVAILABLE'
  | 'KEY_INVALID'
  | 'KEY_REJECTED'
  | 'PLAINTEXT_DETECTED'
  | 'FOREIGN_KEYS_DISABLED'
  | 'SCHEMA_TOO_NEW'
  | 'MIGRATION_INVALID'
  | 'MIGRATION_FAILED';

/**
 * Raised when the local database cannot be opened safely. Messages are for
 * diagnostics only and must never contain financial data or key material.
 */
export class DatabaseInitError extends Error {
  readonly code: DatabaseErrorCode;

  constructor(code: DatabaseErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DatabaseInitError';
    this.code = code;
  }
}

export type BackupErrorCode =
  /** Export: the target file already exists. */
  | 'TARGET_EXISTS'
  | 'PASSPHRASE_INVALID'
  | 'EXPORT_FAILED'
  /** The backup or CSV was made but could not be written to the place the user chose. */
  | 'SAVE_FAILED'
  | 'FILE_MISSING'
  /** The passphrase is wrong or the first page is damaged. SQLCipher cannot tell these apart. */
  | 'CANNOT_OPEN'
  /** A page failed its HMAC: the file was changed or damaged after it was written. */
  | 'TAMPERED'
  | 'CORRUPT'
  | 'NOT_A_BACKUP'
  | 'SCHEMA_TOO_NEW'
  | 'SCHEMA_MISMATCH'
  | 'FOREIGN_KEYS'
  | 'RESTORE_FAILED';

/** Backup and restore failures. Messages never contain the passphrase, paths or ledger data. */
export class BackupError extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'BackupError';
    this.code = code;
  }
}

export function isDatabaseInitError(error: unknown): error is DatabaseInitError {
  return error instanceof DatabaseInitError;
}

/**
 * Development-only diagnostic string (code, message, and driver cause).
 * Startup errors never carry financial data, and key statements drop their cause.
 */
export function describeInitError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const head = isDatabaseInitError(error) ? `${error.code}: ${error.message}` : error.message;
  return error.cause instanceof Error ? `${head} | cause: ${error.cause.message}` : head;
}
