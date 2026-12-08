import type { SQLiteDatabase } from 'expo-sqlite';

import type { SqlExecutor, SqlParams } from './sql-executor';

type ExpoQueryable = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getFirstAsync' | 'getAllAsync'>;

function createQueryExecutor(
  target: ExpoQueryable,
  transaction: SqlExecutor['transaction'],
): SqlExecutor {
  return {
    exec: (sql) => target.execAsync(sql),
    run: async (sql, params: SqlParams = []) => {
      const result = await target.runAsync(sql, [...params]);
      return { changes: result.changes };
    },
    getFirst: <T>(sql: string, params: SqlParams = []) => target.getFirstAsync<T>(sql, [...params]),
    getAll: <T>(sql: string, params: SqlParams = []) => target.getAllAsync<T>(sql, [...params]),
    transaction,
  };
}

export function createExpoSqliteExecutor(db: SQLiteDatabase): SqlExecutor {
  const transaction: SqlExecutor['transaction'] = async <R>(
    task: (tx: SqlExecutor) => Promise<R>,
  ): Promise<R> => {
    let result: { value: R } | undefined;
    await db.withExclusiveTransactionAsync(async (txn) => {
      const joined: SqlExecutor['transaction'] = (nested) => nested(txExecutor);
      const txExecutor = createQueryExecutor(txn, joined);
      result = { value: await task(txExecutor) };
    });
    if (result === undefined) {
      throw new Error('Transaction completed without producing a result');
    }
    return result.value;
  };

  return createQueryExecutor(db, transaction);
}
