import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { seedDefaultCategories } from '@/db/seed';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const clock = () => new Date('2026-12-08T06:00:00.000Z');

describe('seedDefaultCategories', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor);
  });

  afterEach(() => db.close());

  it('inserts every default category once', async () => {
    expect(await seedDefaultCategories(db.executor, clock)).toBe(DEFAULT_CATEGORIES.length);

    const rows = await db.executor.getAll<{ id: string; is_default: number; created_at: string }>(
      'SELECT id, is_default, created_at FROM categories ORDER BY id',
    );
    expect(rows.map((row) => row.id)).toEqual(DEFAULT_CATEGORIES.map((category) => category.id).sort());
    expect(rows.every((row) => row.is_default === 1)).toBe(true);
    expect(rows.every((row) => row.created_at === '2026-12-08T06:00:00.000Z')).toBe(true);
  });

  it('is idempotent and preserves user edits to defaults', async () => {
    await seedDefaultCategories(db.executor, clock);
    await db.executor.run("UPDATE categories SET color = '#000000', deleted_at = ? WHERE id = 'cat_food'", [
      '2026-12-09T00:00:00.000Z',
    ]);

    expect(await seedDefaultCategories(db.executor, clock)).toBe(0);

    const food = await db.executor.getFirst<{ color: string; deleted_at: string | null }>(
      "SELECT color, deleted_at FROM categories WHERE id = 'cat_food'",
    );
    expect(food).toEqual({ color: '#000000', deleted_at: '2026-12-09T00:00:00.000Z' });
  });
});
