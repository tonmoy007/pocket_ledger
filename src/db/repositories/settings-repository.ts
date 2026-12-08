import { isSettingKey, SETTING_SCHEMAS, type AppSettings, type SettingKey } from '@/domain/settings/settings';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import type { SqlExecutor } from '../sql-executor';

export interface SettingsRepository {
  /** Returns parsed JSON values for known keys. Malformed rows are skipped. */
  readAll(): Promise<Record<string, unknown>>;
  write<K extends SettingKey>(key: K, value: AppSettings[K]): Promise<void>;
}

export function createSettingsRepository(db: SqlExecutor, clock: Clock = systemClock): SettingsRepository {
  return {
    async readAll() {
      const rows = await db.getAll<{ key: string; value: string }>('SELECT key, value FROM settings');
      const result: Record<string, unknown> = {};
      for (const row of rows) {
        if (!isSettingKey(row.key)) continue;
        try {
          result[row.key] = JSON.parse(row.value) as unknown;
        } catch {
          // Malformed value: ignored so the default applies.
        }
      }
      return result;
    },

    async write(key, value) {
      const parsed = SETTING_SCHEMAS[key].parse(value);
      await db.run(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, JSON.stringify(parsed), toUtcTimestamp(clock())],
      );
    },
  };
}
