import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { seedDefaultCategories } from '@/db/seed';
import { createShoppingService, type AddResult, type ShoppingService } from '@/services/shopping-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

describe('shopping list (P5 step 1)', () => {
  let db: TestDatabase;
  let service: ShoppingService;
  let now: Date;
  let ids: number;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor);
    await seedDefaultCategories(db.executor);
    now = new Date(2026, 11, 1, 10);
    ids = 0;
    service = createShoppingService({ db: db.executor, newId: () => `id-${String(++ids).padStart(4, '0')}`, clock: () => now });
  });
  afterEach(() => db.close());

  function added(result: AddResult): { rowId: string; itemId: string } {
    if (result.status !== 'added') throw new Error('expected a new row');
    return { rowId: result.rowId, itemId: result.item.id };
  }
  const count = async (sql: string) => (await db.executor.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`))?.n;
  const buy = async (text: string, day: number) => {
    now = new Date(2026, 11, day, 10);
    const row = added(await service.add(text));
    await service.tick(row.rowId);
    await service.finish();
    return row.itemId;
  };

  it('keeps one item and one open row for every spelling of a name', async () => {
    const first = added(await service.add('dim 12'));
    for (const text of ['ডিম', 'Eggs', ' EGG ']) {
      const again = await service.add(text);
      expect(again).toMatchObject({ status: 'on_list', row: { id: first.rowId }, more: { base: 12, unit: 'piece' } });
    }
    expect(await count('items')).toBe(1);
    expect((await service.list()).open).toHaveLength(1);

    await service.raise(first.rowId, { base: 12, unit: 'piece' });
    expect((await service.list()).open[0]?.amount).toEqual({ base: 24, unit: 'piece' });
  });

  it('refuses a second open row and a shared name in the database itself', async () => {
    const { itemId } = added(await service.add('rice'));
    const other = added(await service.add('tawa'));
    const stamp = now.toISOString();
    await expect(db.executor.run("INSERT INTO shopping_items (id, item_id, state, created_at, updated_at) VALUES ('x', ?, 'open', ?, ?)", [itemId, stamp, stamp])).rejects.toThrow(/UNIQUE/);
    await expect(db.executor.run("INSERT INTO item_names (name_key, item_id, label, source, created_at) VALUES ('rice', ?, 'rice', 'typed', ?)", [other.itemId, stamp])).rejects.toThrow(/UNIQUE/);
  });

  it('offers no "Add" when the amounts cannot be added up', async () => {
    await service.add('rice 5 kg');
    expect(await service.add('rice 2 packs')).toMatchObject({ status: 'on_list', more: null });
  });

  it('records a purchase on a tick, takes it back on untick, and never writes a transaction', async () => {
    const { rowId, itemId } = added(await service.add('milk 2 l'));
    await service.tick(rowId);
    await service.tick(rowId);
    expect((await service.item(itemId)).purchases).toMatchObject([{ boughtOn: '2026-12-01', amount: { base: 2000, unit: 'l' }, gapDays: null }]);
    await service.updateRow(rowId, { amount: { base: 1000, unit: 'l' }, brand: ' Aarong ', expectedMinor: 9000 });
    expect((await service.item(itemId)).purchases[0]?.amount).toEqual({ base: 1000, unit: 'l' });
    await service.untick(rowId);
    expect((await service.item(itemId)).purchases).toEqual([]);
    expect((await service.list()).open).toMatchObject([{ id: rowId, brand: 'Aarong', expectedMinor: 9000 }]);
    expect(await count('transactions')).toBe(0);
  });

  it('starts a new row after a tick, and unticking the old one joins them', async () => {
    const first = added(await service.add('eggs 12'));
    await service.tick(first.rowId);
    const second = added(await service.add('eggs 6'));
    expect(second.itemId).toBe(first.itemId);
    await service.untick(first.rowId);
    const list = await service.list();
    expect(list.ticked).toEqual([]);
    expect(list.open).toMatchObject([{ id: second.rowId, amount: { base: 18, unit: 'piece' } }]);
    expect(await count('item_purchases')).toBe(0);
  });

  it('clears ticked rows, keeps the history and can bring them back', async () => {
    const { rowId, itemId } = added(await service.add('rice 5 kg'));
    await service.add('salt');
    await service.tick(rowId);
    const cleared = await service.finish();
    expect(cleared).toEqual([rowId]);
    expect((await service.list()).ticked).toEqual([]);
    expect((await service.item(itemId)).times).toBe(1);
    await service.unfinish(cleared);
    expect((await service.list()).ticked).toHaveLength(1);
    await service.finish();
    // The next row starts with the amount bought last time.
    await service.add('chal');
    expect((await service.list()).open.find((row) => row.item.id === itemId)?.amount).toEqual({ base: 5000, unit: 'kg' });
  });

  it('counts days, not rows, and the gaps between them', async () => {
    const itemId = await buy('oil 5 l', 1);
    await buy('tel 2 l', 1);
    await buy('তেল 5 l', 15);
    const detail = await service.item(itemId);
    expect(detail.times).toBe(2);
    expect(detail.purchases.map((purchase) => purchase.gapDays)).toEqual([14, null, null]);
  });

  it('removes a row and restores it', async () => {
    const { rowId } = added(await service.add('salt'));
    await service.remove(rowId);
    expect((await service.list()).open).toEqual([]);
    await service.restore(rowId);
    expect((await service.list()).open).toHaveLength(1);
  });

  it('offers known and bundled names while typing, exact names first, and misspellings last', async () => {
    await service.add('Eggcup');
    const offers = await service.offers('eg');
    expect(offers.map((offer) => offer.name ?? offer.builtinKey)).toEqual(expect.arrayContaining(['Eggcup', 'egg', 'eggplant']));
    expect((await service.offers('dim'))[0]?.builtinKey).toBe('egg');
    expect((await service.offers('detergant'))[0]?.builtinKey).toBe('detergent');
    expect(await service.offers('e')).toEqual([]);
    const result = await service.addOffer({ itemId: null, builtinKey: 'egg' }, 'eg 6');
    expect(result).toMatchObject({ status: 'added', item: { builtinKey: 'egg' } });
    expect((await service.list()).open.find((row) => row.item.builtinKey === 'egg')?.amount).toEqual({ base: 6, unit: 'piece' });
  });

  it('asks about two items that may be one, and remembers "Keep both"', async () => {
    const eggs = added(await service.add('eggs'));
    const brown = added(await service.add('Brown egg'));
    const view = await service.items();
    expect(view.question).toMatchObject({ keep: { id: eggs.itemId }, other: { id: brown.itemId } });
    await service.keepApart(brown.itemId, eggs.itemId);
    expect((await service.items()).question).toBeNull();
  });

  it('merges names, purchases, rows and photo into one item, and undoes it exactly', async () => {
    await buy('eggs 12', 1);
    const brownId = await buy('Brown egg 6', 8);
    await service.setImage(brownId, 'QUJD');
    const eggs = added(await service.add('dim 12'));
    const brown = added(await service.add('brown egg 6'));
    const snapshot = async () => ({
      names: await db.executor.getAll('SELECT name_key, item_id FROM item_names ORDER BY name_key'),
      purchases: await db.executor.getAll('SELECT id, item_id, bought_on FROM item_purchases ORDER BY id'),
      rows: await db.executor.getAll('SELECT id, item_id, amount_base, state FROM shopping_items ORDER BY id'),
      items: await db.executor.getAll('SELECT id, deleted_at FROM items ORDER BY id'),
      images: await db.executor.getAll('SELECT item_id, jpeg_base64 FROM item_images ORDER BY item_id'),
    });
    const before = await snapshot();

    const { undoGroupId } = await service.merge(eggs.itemId, brownId);
    expect(brown.itemId).toBe(brownId);
    expect((await service.items()).items).toHaveLength(1);
    expect((await service.list()).open).toMatchObject([{ id: eggs.rowId, amount: { base: 18, unit: 'piece' } }]);
    const merged = await service.item(eggs.itemId);
    expect(merged).toMatchObject({ times: 2, image: 'QUJD' });
    expect(await service.add('brown egg')).toMatchObject({ status: 'on_list', row: { id: eggs.rowId } });

    await service.undo(undoGroupId);
    expect(await snapshot()).toEqual(before);
    await expect(service.undo(undoGroupId)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
  });

  it('keeps one item when a bundled one was merged into the user’s own', async () => {
    const eggs = added(await service.add('eggs'));
    const brown = added(await service.add('Brown egg'));
    await service.merge(brown.itemId, eggs.itemId);
    expect(await service.add('dim')).toMatchObject({ status: 'on_list', row: { item: { id: brown.itemId } } });
    expect(await service.addOffer({ itemId: null, builtinKey: 'egg' }, 'dim')).toMatchObject({ status: 'on_list', row: { item: { id: brown.itemId } } });
    expect((await service.offers('egg')).filter((offer) => offer.builtinKey === 'egg')).toEqual([]);
  });

  it('renames an item, still finds it by the old name, and refuses a taken name', async () => {
    const eggs = added(await service.add('eggs'));
    await service.add('salt');
    await service.rename(eggs.itemId, ' Farm  eggs ');
    expect((await service.item(eggs.itemId)).item.name).toBe('Farm eggs');
    expect(await service.add('dim')).toMatchObject({ status: 'on_list', row: { item: { id: eggs.itemId } } });
    await expect(service.rename(eggs.itemId, 'lobon')).rejects.toMatchObject({ code: 'NAME_TAKEN' });
    await expect(service.rename(eggs.itemId, '  ')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('sets an icon or a photo, and refuses anything else', async () => {
    const { itemId } = added(await service.add('onion'));
    await service.setImage(itemId, 'QUJD');
    expect((await service.images()).get(itemId)).toBe('QUJD');
    await service.setIcon(itemId, 'leaf');
    expect((await service.item(itemId)).item.icon).toBe('leaf');
    expect((await service.images()).size).toBe(0);
    await expect(service.setIcon(itemId, 'not-an-icon')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(service.setImage(itemId, 'A'.repeat(55_001))).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(service.setImage(itemId, '"><')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('removes an item with its rows and names, and undoes it', async () => {
    const { itemId } = added(await service.add('salt'));
    const { undoGroupId } = await service.removeItem(itemId);
    expect((await service.list()).open).toEqual([]);
    expect((await service.items()).items).toEqual([]);
    await service.undo(undoGroupId);
    expect((await service.list()).open).toHaveLength(1);
    expect(await service.add('lobon')).toMatchObject({ status: 'on_list' });

    // Added again in between: the new item stays and Undo says it cannot.
    const again = await service.removeItem(itemId);
    await service.add('salt');
    await expect(service.undo(again.undoGroupId)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
    expect((await service.items()).items).toHaveLength(1);
  });

  it('rejects empty input without writing anything', async () => {
    await expect(service.add('   ')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(service.add('x'.repeat(61))).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await count('items')).toBe(0);
  });
});
