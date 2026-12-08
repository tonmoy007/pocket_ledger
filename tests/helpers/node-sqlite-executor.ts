import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { createSerializedExecutor } from '@/db/serialized-executor';
import type { SqlExecutor, SqlParams } from '@/db/sql-executor';

export interface TestDatabase {
  readonly executor: SqlExecutor;
  readonly raw: DatabaseSync;
  close(): void;
}

/**
 * SqlExecutor backed by Node's built-in SQLite, wrapped by the same serialized
 * executor used on device, so transaction and locking logic is shared.
 * Note: this engine has no SQLCipher, which the encryption tests rely on.
 */
export function createTestDatabase(path = ':memory:'): TestDatabase {
  const raw = new DatabaseSync(path);
  const bind = (params: SqlParams): SQLInputValue[] => [...params];

  const executor = createSerializedExecutor({
    exec: async (sql) => {
      raw.exec(sql);
    },
    run: async (sql, params) => {
      const result = raw.prepare(sql).run(...bind(params));
      return { changes: Number(result.changes) };
    },
    getFirst: async <T>(sql: string, params: SqlParams) => {
      const row = raw.prepare(sql).get(...bind(params));
      return row === undefined ? null : (row as T);
    },
    getAll: async <T>(sql: string, params: SqlParams) => raw.prepare(sql).all(...bind(params)) as T[],
  });

  return { executor, raw, close: () => raw.close() };
}
