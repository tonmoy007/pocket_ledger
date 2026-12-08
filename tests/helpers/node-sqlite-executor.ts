import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { SqlExecutor, SqlParams } from '@/db/sql-executor';

export interface TestDatabase {
  readonly executor: SqlExecutor;
  readonly raw: DatabaseSync;
  close(): void;
}

/**
 * SqlExecutor backed by Node's built-in SQLite. Used by integration tests to run
 * the real schema, migrations, and repository SQL without a device.
 * Note: this engine has no SQLCipher, which the encryption tests rely on.
 */
export function createTestDatabase(path = ':memory:'): TestDatabase {
  const raw = new DatabaseSync(path);
  let inTransaction = false;

  const bind = (params: SqlParams): SQLInputValue[] => [...params];

  const executor: SqlExecutor = {
    exec: async (sql) => {
      raw.exec(sql);
    },
    run: async (sql, params = []) => {
      const result = raw.prepare(sql).run(...bind(params));
      return { changes: Number(result.changes) };
    },
    getFirst: async <T>(sql: string, params: SqlParams = []) => {
      const row = raw.prepare(sql).get(...bind(params));
      return row === undefined ? null : (row as T);
    },
    getAll: async <T>(sql: string, params: SqlParams = []) => raw.prepare(sql).all(...bind(params)) as T[],
    transaction: async (task) => {
      if (inTransaction) return task(executor);
      inTransaction = true;
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = await task(executor);
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      } finally {
        inTransaction = false;
      }
    },
  };

  return { executor, raw, close: () => raw.close() };
}
