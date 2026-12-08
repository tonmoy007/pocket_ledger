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

export function isDatabaseInitError(error: unknown): error is DatabaseInitError {
  return error instanceof DatabaseInitError;
}
