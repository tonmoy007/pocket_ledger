import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createSettingsRepository, type SettingsRepository } from '@/db/repositories/settings-repository';
import type { Language } from '@/domain/settings/settings';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

/** Always there: named from the entries when nothing valid is stored (D-206). */
const TAKA = { currency: { code: 'BDT', symbol: '৳' } };

describe('settings repository', () => {
  let db: TestDatabase;
  let repository: SettingsRepository;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor);
    repository = createSettingsRepository(db.executor, () => new Date('2026-12-08T06:00:00.000Z'));
  });

  afterEach(() => db.close());

  it('round-trips and upserts values', async () => {
    await repository.write('language', 'bn');
    await repository.write('themeMode', 'dark');
    await repository.write('language', 'en');

    expect(await repository.readAll()).toEqual({ ...TAKA, language: 'en', themeMode: 'dark' });
    const count = await db.executor.getFirst<{ n: number }>('SELECT count(*) AS n FROM settings');
    expect(count?.n).toBe(2);
  });

  it('round-trips the Quick Add presets', async () => {
    const items = [
      {
        id: 'quick_lunch',
        name: 'Lunch',
        type: 'expense' as const,
        categoryId: 'cat_food',
        defaultAmountMinor: 15_000,
        description: null,
        notes: null,
      },
    ];
    await repository.write('quickAddItems', items);
    expect(await repository.readAll()).toEqual({ ...TAKA, quickAddItems: items });
  });

  it('rejects values outside the allowlist before writing', async () => {
    await expect(repository.write('language', 'fr' as Language)).rejects.toThrow();
    expect(await repository.readAll()).toEqual(TAKA);
  });

  it('skips malformed JSON and unknown keys', async () => {
    const now = '2026-12-08T06:00:00.000Z';
    await db.executor.run("INSERT INTO settings (key, value, updated_at) VALUES ('language', '{oops', ?)", [now]);
    await db.executor.run("INSERT INTO settings (key, value, updated_at) VALUES ('unknown', '\"x\"', ?)", [now]);
    await db.executor.run("INSERT INTO settings (key, value, updated_at) VALUES ('themeMode', '\"light\"', ?)", [now]);

    expect(await repository.readAll()).toEqual({ ...TAKA, themeMode: 'light' });
  });
});
