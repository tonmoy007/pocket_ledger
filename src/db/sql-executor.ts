/**
 * Minimal persistence port used by repositories, migrations, and seeding.
 * Implemented by expo-sqlite on device and by node:sqlite in tests, so SQL
 * behaviour is exercised against a real SQLite engine in both environments.
 */
export type SqlValue = string | number | null;
export type SqlParams = readonly SqlValue[];

export interface SqlRunResult {
  readonly changes: number;
}

export interface SqlExecutor {
  /** Executes one or more statements without parameters. Never pass user input. */
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlParams): Promise<SqlRunResult>;
  getFirst<T>(sql: string, params?: SqlParams): Promise<T | null>;
  getAll<T>(sql: string, params?: SqlParams): Promise<T[]>;
  /**
   * Runs `task` atomically. Commits when the task resolves, rolls back when it rejects.
   * Calling `transaction` on the executor passed to `task` joins the outer transaction.
   */
  transaction<R>(task: (tx: SqlExecutor) => Promise<R>): Promise<R>;
}
