export interface Migration {
  /** Monotonic, contiguous, starting at 1. Stored in `PRAGMA user_version`. */
  readonly version: number;
  readonly name: string;
  /** Static DDL/DML only. Must never contain user-provided values. */
  readonly up: string;
}
