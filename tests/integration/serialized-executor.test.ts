import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createSerializedExecutor, type SqlDriver } from '@/db/serialized-executor';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = '2026-12-08T06:00:00.000Z';

function recordingDriver(failOn?: string) {
  const log: string[] = [];
  const driver: SqlDriver = {
    exec: async (sql) => {
      log.push(sql);
      if (sql === failOn) throw new Error(`failed: ${sql}`);
    },
    run: async (sql) => {
      log.push(sql);
      if (sql === failOn) throw new Error(`failed: ${sql}`);
      return { changes: 1 };
    },
    getFirst: async () => null,
    getAll: async () => [],
  };
  return { driver, log };
}

describe('createSerializedExecutor', () => {
  it('wraps a transaction in BEGIN IMMEDIATE / COMMIT on the same connection', async () => {
    const { driver, log } = recordingDriver();
    const executor = createSerializedExecutor(driver);
    await executor.transaction(async (tx) => {
      await tx.run('INSERT a', []);
    });
    expect(log).toEqual(['BEGIN IMMEDIATE', 'INSERT a', 'COMMIT']);
  });

  it('rolls back and rethrows when the task fails', async () => {
    const { driver, log } = recordingDriver('INSERT bad');
    const executor = createSerializedExecutor(driver);
    await expect(
      executor.transaction(async (tx) => {
        await tx.run('INSERT ok', []);
        await tx.run('INSERT bad', []);
      }),
    ).rejects.toThrow('failed: INSERT bad');
    expect(log).toEqual(['BEGIN IMMEDIATE', 'INSERT ok', 'INSERT bad', 'ROLLBACK']);
  });

  it('runs top-level calls only after an in-flight transaction finishes', async () => {
    const { driver, log } = recordingDriver();
    const executor = createSerializedExecutor(driver);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const tx = executor.transaction(async (inner) => {
      await inner.run('TX 1', []);
      await gate;
      await inner.run('TX 2', []);
    });
    const outside = executor.run('OUTSIDE', []);
    await Promise.resolve();
    release();
    await Promise.all([tx, outside]);

    expect(log).toEqual(['BEGIN IMMEDIATE', 'TX 1', 'TX 2', 'COMMIT', 'OUTSIDE']);
  });

  it('keeps working after a failed call', async () => {
    const { driver, log } = recordingDriver('BROKEN');
    const executor = createSerializedExecutor(driver);
    await expect(executor.run('BROKEN', [])).rejects.toThrow();
    await executor.run('NEXT', []);
    expect(log).toEqual(['BROKEN', 'NEXT']);
  });
});

describe('serialized executor on SQLite', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
  });

  afterEach(() => db.close());

  const insertReceipt = (executor: TestDatabase['executor'], id: string) =>
    executor.run(`INSERT INTO receipts (id, ocr_status, created_at, updated_at) VALUES (?, 'completed', ?, ?)`, [
      id,
      NOW,
      NOW,
    ]);

  it('does not let a concurrent write be rolled back with a failing transaction', async () => {
    const failing = db.executor.transaction(async (tx) => {
      await insertReceipt(tx, 'inside');
      await new Promise((resolve) => setTimeout(resolve, 5));
      throw new Error('boom');
    });
    const concurrent = insertReceipt(db.executor, 'outside');

    await expect(failing).rejects.toThrow('boom');
    await concurrent;

    const ids = await db.executor.getAll<{ id: string }>('SELECT id FROM receipts ORDER BY id');
    expect(ids.map((row) => row.id)).toEqual(['outside']);
  });

  it('joins nested transactions into the outer one', async () => {
    await expect(
      db.executor.transaction(async (tx) => {
        await tx.transaction(async (nested) => insertReceipt(nested, 'nested'));
        throw new Error('outer failure');
      }),
    ).rejects.toThrow('outer failure');

    const count = await db.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM receipts');
    expect(count?.n).toBe(0);
  });
});
