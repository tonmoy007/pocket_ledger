import type { SQLiteDatabase } from 'expo-sqlite';

import { createSerializedExecutor } from './serialized-executor';
import type { SqlExecutor } from './sql-executor';

/**
 * Device executor. Deliberately avoids `withExclusiveTransactionAsync`, which opens
 * a second native connection that does not carry the SQLCipher key.
 */
export function createExpoSqliteExecutor(db: SQLiteDatabase): SqlExecutor {
  return createSerializedExecutor({
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params) => {
      const result = await db.runAsync(sql, [...params]);
      return { changes: result.changes };
    },
    getFirst: (sql, params) => db.getFirstAsync(sql, [...params]),
    getAll: (sql, params) => db.getAllAsync(sql, [...params]),
  });
}
