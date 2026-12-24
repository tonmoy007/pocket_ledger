import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { seedDefaultCategories } from '@/db/seed';
import { createShoppingService, type ShoppingService } from '@/services/shopping-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

describe('shopping suggestions (P5 step 3)', () => {
  let db: TestDatabase;
  let service: ShoppingService;
  let now: Date;
  let ids: number;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor);
    await seedDefaultCategories(db.executor);
    ids = 0;
    service = createShoppingService({ db: db.executor, newId: () => `id-${String(++ids).padStart(4, '0')}`, clock: () => now });
  });
  afterEach(() => db.close());

  /** Days counted from 1 January 2026. */
  const on = (day: number) => {
    now = new Date(2026, 0, 1 + day, 10);
  };
  const buy = async (text: string, day: number) => {
    on(day);
    const added = await service.add(text);
    if (added.status !== 'added') throw new Error('expected a new row');
    await service.tick(added.rowId);
    await service.finish();
    return added.item.id;
  };
  const due = async () => (await service.suggestions()).due.map((entry) => entry.item.id);

  it('suggests a steady item with its reason, and leaves it out while it is on the list', async () => {
    let rice = '';
    for (const day of [0, 7, 14]) rice = await buy('rice 5 kg', day);
    on(17);
    expect(await due()).toEqual([]);
    on(20);
    const [suggestion] = (await service.suggestions()).due;
    expect(suggestion).toMatchObject({ item: { id: rice }, amount: { base: 5000 }, rhythm: { everyDays: 7, lastOn: '2026-01-15', dates: ['2026-01-15', '2026-01-08', '2026-01-01'] } });

    const added = await service.addOffer({ itemId: rice, builtinKey: null }, '');
    expect(await due()).toEqual([]);
    if (added.status === 'added') await service.tick(added.rowId);
    // Ticked today, not finished yet.
    expect(await due()).toEqual([]);
  });

  it('puts the most overdue first and daily items under "Often bought"', async () => {
    let [rice, soap, milk] = ['', '', ''];
    for (const day of [0, 7, 14]) rice = await buy('rice', day);
    for (const day of [2, 9, 16]) soap = await buy('soap', day);
    for (const day of [18, 19, 20]) milk = await buy('milk', day);
    on(20);
    const view = await service.suggestions();
    expect([...view.due.map((entry) => entry.item.id)]).toEqual([rice]);
    on(22);
    const later = await service.suggestions();
    expect(later.due.map((entry) => entry.item.id)).toEqual([rice, soap]);
    expect(later.often.map((item) => item.id)).toEqual([milk]);
  });

  it('hides after "Not now", for good after the second, until bought again', async () => {
    let rice = '';
    for (const day of [0, 20, 40]) rice = await buy('rice', day);
    on(58);
    expect(await due()).toEqual([rice]);
    const first = await service.notNow(rice);
    expect(first).toEqual({ before: { hiddenUntil: null, skips: 0 }, untilBought: false });
    expect(await due()).toEqual([]);
    await service.undoNotNow(rice, first.before);
    expect(await due()).toEqual([rice]);

    await service.notNow(rice);
    on(68);
    expect(await due()).toEqual([rice]);
    expect((await service.notNow(rice)).untilBought).toBe(true);
    on(79);
    expect(await due()).toEqual([]);
    await buy('rice', 79);
    on(99);
    expect(await due()).toEqual([rice]);
  });

  it('follows the days the user set, after one purchase, and the switch', async () => {
    const oil = await buy('oil', 0);
    await service.setSuggesting(oil, { suggest: true, buyEveryDays: 30 });
    on(22);
    expect(await due()).toEqual([]);
    on(23);
    expect(await due()).toEqual([oil]);
    expect(await service.item(oil)).toMatchObject({ item: { buyEveryDays: 30, suggest: true }, rhythm: { everyDays: 30, own: true } });
    // Days the user set do not run out (D-240).
    on(90);
    expect(await due()).toEqual([oil]);
    expect((await service.item(oil))?.quiet).toBeNull();
    await service.notNow(oil);
    expect((await service.item(oil))?.quiet).toMatchObject({ why: 'hidden' });
    await service.setSuggesting(oil, { suggest: false, buyEveryDays: 30 });
    expect(await due()).toEqual([]);
    for (const buyEveryDays of [0, 366, 1.5]) await expect(service.setSuggesting(oil, { suggest: true, buyEveryDays })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
