import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { createSerializedExecutor } from '@/db/serialized-executor';
import type { SqlExecutor, SqlParams } from '@/db/sql-executor';

const ROOT = join(__dirname, '..', '..');
const LIB_DIR = join(ROOT, '.sqlcipher-test');
const PYTHON_FILE = join(LIB_DIR, 'python');
const BRIDGE = join(ROOT, 'scripts', 'sqlcipher-test', 'bridge.py');

/**
 * True when `npm run test:sqlcipher` (scripts/sqlcipher-test/build.sh) has built the
 * SQLCipher that expo-sqlite vendors. Without it the SQLCipher tests are skipped.
 */
export const sqlcipherAvailable = existsSync(join(LIB_DIR, 'libsqlite3.so.0')) && existsSync(PYTHON_FILE);

if (!sqlcipherAvailable && process.env.REQUIRE_SQLCIPHER === '1') {
  // CI sets this, so the backup tests can never be skipped there without anyone noticing.
  throw new Error('REQUIRE_SQLCIPHER is set but the SQLCipher test build is missing (run scripts/sqlcipher-test/build.sh)');
}

export interface SqlcipherTestDatabase {
  readonly executor: SqlExecutor;
  close(): Promise<void>;
}

interface Response {
  id: number;
  ok: boolean;
  error?: string;
  changes?: number;
  rows?: Record<string, unknown>[];
}

/**
 * A real SQLCipher connection (the same 4.x source and codec flags as the Android
 * build) behind the same serialized executor the app uses on device.
 */
export function openSqlcipherDatabase(path: string): SqlcipherTestDatabase {
  const python = readFileSync(PYTHON_FILE, 'utf8').trim();
  const child: ChildProcessWithoutNullStreams = spawn(python, ['-I', BRIDGE, path], {
    env: { ...process.env, LD_LIBRARY_PATH: LIB_DIR },
  });
  // SQLCipher logs codec errors (for example a failed HMAC) to stderr; the tests assert on results instead.
  child.stderr.resume();

  let nextId = 1;
  const pending = new Map<number, { resolve: (r: Response) => void; reject: (e: Error) => void }>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const response = JSON.parse(line) as Response;
    const waiter = pending.get(response.id);
    pending.delete(response.id);
    waiter?.resolve(response);
  });
  child.on('exit', () => {
    for (const waiter of pending.values()) waiter.reject(new Error('SQLCipher bridge exited'));
    pending.clear();
  });

  const call = (op: string, sql = '', params: SqlParams = []): Promise<Response> =>
    new Promise<Response>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      child.stdin.write(`${JSON.stringify({ id, op, sql, params })}\n`);
    }).then((response) => {
      if (!response.ok) throw new Error(response.error ?? 'SQLCipher error');
      return response;
    });

  const executor = createSerializedExecutor({
    exec: async (sql) => {
      await call('exec', sql);
    },
    run: async (sql, params) => ({ changes: (await call('run', sql, params)).changes ?? 0 }),
    getFirst: async <T>(sql: string, params: SqlParams) => ((await call('all', sql, params)).rows?.[0] ?? null) as T | null,
    getAll: async <T>(sql: string, params: SqlParams) => ((await call('all', sql, params)).rows ?? []) as T[],
  });

  return {
    executor,
    close: async () => {
      await call('close').catch(() => undefined);
      child.stdin.end();
    },
  };
}
