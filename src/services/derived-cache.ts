import { createDerivedCacheRepository } from '@/db/repositories/derived-cache-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { toLocalDate } from '@/domain/date/local-date';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

/**
 * Bump when the shape of any cached value changes, so an app update never reads a figure stored by
 * an older version.
 */
export const DERIVED_CACHE_FORMAT = 2;

/**
 * Figures computed from the ledger, kept until the next ledger write or the next local day (D-53).
 * Computed on demand only. A cache that cannot be read or written never stops a screen: the
 * figure is computed again.
 */
export interface DerivedCache {
  /** The cached value for `key`, or the result of `compute`, which is then stored. */
  get<T>(key: string, compute: () => Promise<T>): Promise<T>;
}

interface Envelope {
  readonly format: number;
  readonly data: unknown;
}

function isEnvelope(value: unknown): value is Envelope {
  return typeof value === 'object' && value !== null && 'format' in value && 'data' in value;
}

export function createDerivedCache(db: SqlExecutor, clock: Clock = systemClock): DerivedCache {
  const repository = createDerivedCacheRepository(db);
  return {
    async get<T>(key: string, compute: () => Promise<T>): Promise<T> {
      const fullKey = `${key}#${DERIVED_CACHE_FORMAT}`;
      let version: number;
      let day: string;
      try {
        version = await repository.ledgerVersion();
        day = toLocalDate(clock());
        const stored = await repository.read(fullKey, version, day);
        if (stored !== null) {
          const parsed: unknown = JSON.parse(stored);
          // The value was written by this function from the same `compute` under the same key.
          if (isEnvelope(parsed) && parsed.format === DERIVED_CACHE_FORMAT) return parsed.data as T;
        }
      } catch {
        return compute();
      }
      const value = await compute();
      try {
        // Store only if nothing was written and the day did not change while computing, so a figure
        // is never filed under a version or day it does not match.
        if ((await repository.ledgerVersion()) === version && toLocalDate(clock()) === day) {
          const envelope: Envelope = { format: DERIVED_CACHE_FORMAT, data: value };
          await repository.write(fullKey, version, day, JSON.stringify(envelope), toUtcTimestamp(clock()));
        }
      } catch {
        // The figure is still correct; it is computed again next time.
      }
      return value;
    },
  };
}
