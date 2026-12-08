import { DatabaseInitError } from './errors';
import { MIGRATIONS, type Migration } from './migrations';
import type { SqlExecutor } from './sql-executor';

export interface MigrationResult {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly applied: readonly number[];
}

export function assertValidMigrations(migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    const expected = index + 1;
    if (!Number.isSafeInteger(migration.version) || migration.version !== expected) {
      throw new DatabaseInitError(
        'MIGRATION_INVALID',
        `Migration at position ${index} has version ${migration.version}; expected ${expected}`,
      );
    }
  });
}

export async function getSchemaVersion(db: SqlExecutor): Promise<number> {
  const row = await db.getFirst<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
    throw new DatabaseInitError('MIGRATION_INVALID', 'Unable to read schema version');
  }
  return version;
}

/**
 * Applies pending migrations in order. Each migration and its version bump run in
 * a single transaction, so a failure leaves the database at the previous version.
 * Re-running after success is a no-op.
 */
export async function migrate(
  db: SqlExecutor,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<MigrationResult> {
  assertValidMigrations(migrations);
  const fromVersion = await getSchemaVersion(db);
  const latest = migrations.length;

  if (fromVersion > latest) {
    throw new DatabaseInitError(
      'SCHEMA_TOO_NEW',
      `Database schema version ${fromVersion} is newer than supported version ${latest}`,
    );
  }

  const applied: number[] = [];
  for (const migration of migrations.slice(fromVersion)) {
    try {
      await db.transaction(async (tx) => {
        await tx.exec(migration.up);
        // Safe interpolation: version is validated as a safe integer above.
        await tx.exec(`PRAGMA user_version = ${migration.version}`);
      });
    } catch (cause) {
      throw new DatabaseInitError(
        'MIGRATION_FAILED',
        `Migration ${migration.version} (${migration.name}) failed`,
        { cause },
      );
    }
    applied.push(migration.version);
  }

  return { fromVersion, toVersion: await getSchemaVersion(db), applied };
}
