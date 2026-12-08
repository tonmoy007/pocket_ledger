import type { SqlExecutor, SqlParams, SqlRunResult } from './sql-executor';

/** Raw single-connection driver. No locking or transaction semantics of its own. */
export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params: SqlParams): Promise<SqlRunResult>;
  getFirst<T>(sql: string, params: SqlParams): Promise<T | null>;
  getAll<T>(sql: string, params: SqlParams): Promise<T[]>;
}

function createMutex() {
  let tail: Promise<void> = Promise.resolve();
  return function runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = tail.then(task, task);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

/**
 * Wraps a single keyed connection so that a transaction can never absorb
 * unrelated queries: every top-level call waits for the running transaction.
 *
 * Transactions run on the same connection (SQLCipher keys are per connection,
 * so a second connection would not be able to read the database).
 * Inside `transaction`, use only the `tx` executor; calling the outer executor
 * from inside a task waits for the task itself and deadlocks.
 */
export function createSerializedExecutor(driver: SqlDriver): SqlExecutor {
  const runExclusive = createMutex();

  const txExecutor: SqlExecutor = {
    exec: (sql) => driver.exec(sql),
    run: (sql, params = []) => driver.run(sql, params),
    getFirst: <T>(sql: string, params: SqlParams = []) => driver.getFirst<T>(sql, params),
    getAll: <T>(sql: string, params: SqlParams = []) => driver.getAll<T>(sql, params),
    transaction: (task) => task(txExecutor),
  };

  return {
    exec: (sql) => runExclusive(() => driver.exec(sql)),
    run: (sql, params = []) => runExclusive(() => driver.run(sql, params)),
    getFirst: <T>(sql: string, params: SqlParams = []) => runExclusive(() => driver.getFirst<T>(sql, params)),
    getAll: <T>(sql: string, params: SqlParams = []) => runExclusive(() => driver.getAll<T>(sql, params)),
    transaction: (task) =>
      runExclusive(async () => {
        await driver.exec('BEGIN IMMEDIATE');
        try {
          const result = await task(txExecutor);
          await driver.exec('COMMIT');
          return result;
        } catch (error) {
          await driver.exec('ROLLBACK').catch(() => undefined);
          throw error;
        }
      }),
  };
}
