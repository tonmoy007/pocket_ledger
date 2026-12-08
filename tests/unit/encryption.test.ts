import { mkdtempSync, openSync, readSync, closeSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  applyDatabaseKey,
  bytesToHex,
  getOrCreateDatabaseKey,
  verifyFileEncrypted,
  type KeyStore,
} from '@/db/encryption';
import type { SqlExecutor } from '@/db/sql-executor';

import { createTestDatabase } from '../helpers/node-sqlite-executor';

const VALID_KEY = 'a'.repeat(64);

function memoryKeyStore(initial: string | null = null): KeyStore & { value: string | null } {
  const store = {
    value: initial,
    get: async () => store.value,
    set: async (value: string) => {
      store.value = value;
    },
  };
  return store;
}

const fixedRandom = async (count: number) => Uint8Array.from({ length: count }, (_, index) => index);

function fakeCipherExecutor(options: { cipherVersion: string | null; rejectKey?: boolean }) {
  const statements: string[] = [];
  const executor: SqlExecutor = {
    exec: async (sql) => {
      statements.push(sql);
    },
    run: async () => ({ changes: 0 }),
    getFirst: async <T>(sql: string) => {
      statements.push(sql);
      if (sql === 'PRAGMA cipher_version') {
        return (options.cipherVersion === null ? null : { cipher_version: options.cipherVersion }) as T | null;
      }
      if (options.rejectKey) throw new Error('file is not a database');
      return { n: 0 } as T;
    },
    getAll: async () => [],
    transaction: (task) => task(executor),
  };
  return { executor, statements };
}

describe('getOrCreateDatabaseKey', () => {
  it('creates, persists, and returns a 32-byte hex key on first launch', async () => {
    const store = memoryKeyStore();
    const key = await getOrCreateDatabaseKey(store, fixedRandom);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).toBe(bytesToHex(await fixedRandom(32)));
    expect(store.value).toBe(key);
  });

  it('returns the existing key without generating a new one', async () => {
    const random = jest.fn(fixedRandom);
    const key = await getOrCreateDatabaseKey(memoryKeyStore(VALID_KEY), random);
    expect(key).toBe(VALID_KEY);
    expect(random).not.toHaveBeenCalled();
  });

  it('refuses a malformed stored key instead of replacing it', async () => {
    const store = memoryKeyStore("abc' ; DROP TABLE x; --");
    await expect(getOrCreateDatabaseKey(store, fixedRandom)).rejects.toMatchObject({ code: 'KEY_INVALID' });
    expect(store.value).toBe("abc' ; DROP TABLE x; --");
  });

  it('fails when secure storage cannot be read or written', async () => {
    const unreadable: KeyStore = { get: () => Promise.reject(new Error('locked')), set: async () => undefined };
    await expect(getOrCreateDatabaseKey(unreadable, fixedRandom)).rejects.toMatchObject({
      code: 'KEY_STORE_UNAVAILABLE',
    });

    const unwritable: KeyStore = { get: async () => null, set: () => Promise.reject(new Error('full')) };
    await expect(getOrCreateDatabaseKey(unwritable, fixedRandom)).rejects.toMatchObject({
      code: 'KEY_STORE_UNAVAILABLE',
    });
  });

  it('rejects a short random buffer', async () => {
    await expect(getOrCreateDatabaseKey(memoryKeyStore(), async () => new Uint8Array(8))).rejects.toMatchObject({
      code: 'KEY_INVALID',
    });
  });
});

describe('applyDatabaseKey', () => {
  it('fails closed on a real SQLite build without SQLCipher (no plaintext fallback)', async () => {
    const db = createTestDatabase();
    try {
      await expect(applyDatabaseKey(db.executor, VALID_KEY)).rejects.toMatchObject({ code: 'CIPHER_UNAVAILABLE' });
    } finally {
      db.close();
    }
  });

  it('applies the raw key and verifies it can read the schema', async () => {
    const { executor, statements } = fakeCipherExecutor({ cipherVersion: '4.6.1 community' });
    await applyDatabaseKey(executor, VALID_KEY);
    expect(statements).toEqual([
      'PRAGMA cipher_version',
      `PRAGMA key = "x'${VALID_KEY}'"`,
      'SELECT count(*) AS n FROM sqlite_master',
    ]);
  });

  it('never interpolates a malformed key', async () => {
    const { executor, statements } = fakeCipherExecutor({ cipherVersion: '4.6.1' });
    await expect(applyDatabaseKey(executor, `${'a'.repeat(62)}'"`)).rejects.toMatchObject({ code: 'KEY_INVALID' });
    expect(statements.some((sql) => sql.startsWith('PRAGMA key'))).toBe(false);
  });

  it('reports a key that cannot decrypt the database', async () => {
    const { executor } = fakeCipherExecutor({ cipherVersion: '4.6.1', rejectKey: true });
    await expect(applyDatabaseKey(executor, VALID_KEY)).rejects.toMatchObject({ code: 'KEY_REJECTED' });
  });
});

describe('verifyFileEncrypted', () => {
  it('rejects a real plaintext SQLite file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pocketledger-'));
    const path = join(dir, 'plain.db');
    try {
      const db = createTestDatabase(path);
      await db.executor.exec('CREATE TABLE t (x INTEGER) STRICT; INSERT INTO t VALUES (1);');
      db.close();

      const readHeader = async (count: number) => {
        const fd = openSync(path, 'r');
        try {
          const buffer = Buffer.alloc(count);
          const read = readSync(fd, buffer, 0, count, 0);
          return new Uint8Array(buffer.subarray(0, read));
        } finally {
          closeSync(fd);
        }
      };

      await expect(verifyFileEncrypted(readHeader)).rejects.toMatchObject({ code: 'PLAINTEXT_DETECTED' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts a header that is not the SQLite plaintext magic', async () => {
    await expect(verifyFileEncrypted(async (count) => fixedRandom(count))).resolves.toBe('verified');
  });

  it('reports files too short to verify', async () => {
    await expect(verifyFileEncrypted(async () => new Uint8Array(0))).resolves.toBe('unverified');
  });
});
