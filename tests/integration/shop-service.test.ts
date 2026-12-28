import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { MIGRATIONS } from '@/db/migrations';
import { seedDefaultCategories } from '@/db/seed';
import { createShopService, type ShopService } from '@/services/shop-service';
import { createShoppingService, type ShoppingService } from '@/services/shopping-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const [KB, KACHA, CITY] = ['kb', 'kacha bazar', 'city super shop'];

describe('shops and notes (D-307 to D-310)', () => {
  let db: TestDatabase;
  let shopping: ShoppingService;
  let shops: ShopService;
  let now: Date;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor);
    await seedDefaultCategories(db.executor);
    let ids = 0;
    now = new Date(2026, 11, 1, 10);
    const clock = () => now;
    shopping = createShoppingService({ db: db.executor, newId: () => `id-${String(++ids).padStart(4, '0')}`, clock });
    shops = createShopService({ db: db.executor, clock });
  });
  afterEach(() => db.close());

  const buy = async (text: string, day: number, merchant: string, paidMinor: number | null) => {
    now = new Date(2026, 11, day, 10);
    const row = await shopping.add(text);
    if (row.status !== 'added') throw new Error('expected a new row');
    await shopping.tick(row.rowId);
    await shopping.finish({ boughtOn: null, merchant, prices: paidMinor === null ? [] : [{ rowId: row.rowId, paidMinor }] });
    return row.item.id;
  };
  const cheapest = async (itemId: string) => (await shopping.item(itemId)).prices?.cheapest?.merchantKey ?? null;

  it('upgrades a version 18 ledger and refuses broken rows', async () => {
    const old = createTestDatabase();
    try {
      await configureConnection(old.executor);
      await migrate(old.executor, MIGRATIONS.slice(0, 18));
      await old.executor.run("INSERT INTO items (id, name, created_at, updated_at) VALUES ('i', 'Rice', 't', 't')");
      await migrate(old.executor);
      expect(await old.executor.getAll('SELECT id, name FROM items')).toEqual([{ id: 'i', name: 'Rice' }]);
      const note = (rating: string, text: string) => old.executor.run(`INSERT INTO item_shop_notes (item_id, shop_key, rating, note, created_at, updated_at) VALUES ('i', 's', ${rating}, ${text}, 't', 't')`);
      await expect(note('NULL', 'NULL')).rejects.toThrow();
      await expect(note("'bad'", 'NULL')).rejects.toThrow();
      await note("'ok'", 'NULL');
      await expect(old.executor.run("INSERT INTO shop_joins (merchant_key, shop_key, shop_name, created_at) VALUES ('a', 'a', 'A', 't')")).rejects.toThrow();
      expect(await old.executor.getAll('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      old.close();
    }
  });

  it('reminds about an item at the chosen shop', async () => {
    const onion = await buy('onion 1 kg', 1, 'Kacha Bazar', 5_000);
    await buy('onion 1 kg', 2, 'City Super Shop', 6_000);
    const salt = await buy('salt', 3, 'City Super Shop', null);
    expect((await shops.shops()).map((shop) => shop.key)).toEqual([CITY, KACHA]);

    await shops.setItemNote(onion, KACHA, { rating: 'good', note: '  dry ' });
    expect((await shops.hints(KACHA, [onion, salt])).get(onion)).toEqual({ note: { rating: 'good', note: 'dry' }, price: { kind: 'cheapest' }, unit: 'kg' });
    const city = await shops.hints(CITY, [onion, salt]);
    expect(city.get(onion)).toMatchObject({ note: null, price: { kind: 'elsewhere', merchant: 'Kacha Bazar', lessMinor: 1_000 } });
    expect(city.has(salt)).toBe(false);
  });

  it('does not send the user to a shop marked Avoid, and shows it under Better elsewhere', async () => {
    const onion = await buy('onion 1 kg', 1, 'Kacha Bazar', 5_000);
    await buy('onion 1 kg', 2, 'City Super Shop', 6_000);
    expect(await cheapest(onion)).toBe(KACHA);
    await shops.setItemNote(onion, KACHA, { rating: 'avoid', note: '' });
    expect(await cheapest(onion)).toBe(CITY);
    expect((await shopping.report(onion, 'months3')).shopNotes.get(KACHA)).toEqual({ rating: 'avoid', note: null });
    expect(await shops.shop(KACHA)).toMatchObject({ compared: 1, cheapestHere: [], elsewhere: [{ item: { id: onion } }], rest: [] });

    await shops.setItemNote(onion, KACHA, { rating: null, note: ' ' });
    expect(await cheapest(onion)).toBe(KACHA);
  });

  it('lists what was bought there without a price as well', async () => {
    const salt = await buy('salt', 3, 'City Super Shop', null);
    expect((await shops.shop(CITY)).rest).toMatchObject([{ item: { id: salt }, priceMinor: null, date: '2026-12-03', hint: null }]);
    await expect(shops.shop('nowhere')).rejects.toThrow();
  });

  it('joins two names of a shop and takes it back, without touching a purchase', async () => {
    const onion = await buy('onion 1 kg', 1, 'KB', 5_000);
    await buy('onion 1 kg', 2, 'City Super Shop', 6_000);
    await buy('onion 1 kg', 3, 'Kacha Bazar', 5_500);
    await shops.setItemNote(onion, KB, { rating: 'good', note: '' });
    await shops.setShopNote(KB, 'Cash only');
    const purchases = () => db.executor.getAll('SELECT * FROM item_purchases ORDER BY id');
    const before = await purchases();

    const joined = await shops.join(KB, KACHA);
    expect((await shops.shops()).map((shop) => shop.name)).toEqual(['Kacha Bazar', 'City Super Shop']);
    expect((await shopping.item(onion)).prices?.shops.find((shop) => shop.merchantKey === KACHA)).toMatchObject({ merchant: 'Kacha Bazar', times: 2, priceMinor: 5_500 });
    expect(await shops.shop(KB)).toMatchObject({ shop: { key: KACHA }, note: 'Cash only', joined: [{ key: KB, name: 'KB' }] });
    expect((await shops.hints(KB, [onion])).get(onion)?.note).toEqual({ rating: 'good', note: null });
    expect(await purchases()).toEqual(before);

    await shops.undoJoin(joined);
    expect((await shops.shops()).map((shop) => shop.key)).toEqual([KACHA, CITY, KB]);
    expect((await shops.shop(KB)).note).toBe('Cash only');
    expect((await shops.shop(KACHA)).note).toBeNull();
  });

  it('keeps joins one step deep, and Undo restores the earlier ones', async () => {
    await buy('onion 1 kg', 1, 'KB', 5_000);
    await buy('onion 1 kg', 2, 'Kacha Bazar', 5_000);
    await buy('onion 1 kg', 3, 'City Super Shop', 5_000);
    await shops.join(KB, KACHA);
    const second = await shops.join(KACHA, CITY);
    expect(await shops.shops()).toHaveLength(1);
    const stored = () => db.executor.getAll('SELECT merchant_key, shop_key FROM shop_joins ORDER BY merchant_key');
    expect(await stored()).toEqual([{ merchant_key: KACHA, shop_key: CITY }, { merchant_key: KB, shop_key: CITY }]);
    await shops.undoJoin(second);
    expect(await stored()).toEqual([{ merchant_key: KB, shop_key: KACHA }]);
    await expect(shops.join(CITY, CITY)).rejects.toThrow();
    await expect(shops.join(KB, CITY)).rejects.toThrow();
  });

  it('clears a note written under a joined name, and refuses a wrong one', async () => {
    const onion = await buy('onion 1 kg', 1, 'KB', 5_000);
    await buy('onion 1 kg', 2, 'Kacha Bazar', 5_000);
    await shops.setItemNote(onion, KB, { rating: 'ok', note: '' });
    await shops.join(KB, KACHA);
    await shops.setItemNote(onion, KACHA, { rating: null, note: '' });
    expect((await shops.hints(KACHA, [onion])).get(onion)?.note).toBeNull();
    await expect(shops.setItemNote(onion, KACHA, { rating: 'bad', note: '' })).rejects.toThrow();
    await expect(shops.setItemNote(onion, KACHA, { rating: 'ok', note: 'x'.repeat(141) })).rejects.toThrow();
    await expect(shops.setItemNote('nothing', KACHA, { rating: 'ok', note: '' })).rejects.toThrow();
  });

  it('moves notes along when items are merged, and back on Undo', async () => {
    const onion = await buy('onion 1 kg', 1, 'KB', 5_000);
    const other = await buy('piyaj deshi 1 kg', 2, 'Kacha Bazar', 5_000);
    await shops.setItemNote(onion, KB, { rating: 'good', note: '' });
    await shops.setItemNote(other, KB, { rating: 'avoid', note: '' });
    await shops.setItemNote(other, KACHA, { rating: 'ok', note: 'small' });
    const { undoGroupId } = await shopping.merge(onion, other);
    const notes = async (id: string) => Object.fromEntries((await shopping.report(id, 'months3')).shopNotes);
    expect(await notes(onion)).toEqual({ [KB]: { rating: 'good', note: null }, [KACHA]: { rating: 'ok', note: 'small' } });
    await shopping.undo(undoGroupId);
    expect(await notes(onion)).toEqual({ [KB]: { rating: 'good', note: null } });
    expect(await notes(other)).toEqual({ [KB]: { rating: 'avoid', note: null }, [KACHA]: { rating: 'ok', note: 'small' } });
  });

  it('asks once about at most three items of the latest shopping (D-311)', async () => {
    const id = async (text: string, day: number) => buy(text, day, 'Kacha Bazar', null);
    const [onion, salt, rice, eggs] = [await id('onion 1 kg', 10), await id('salt', 10), await id('rice 5 kg', 10), await id('eggs 12', 10)];
    await id('eggs 12', 9);
    now = new Date(2026, 11, 10, 20);
    await shops.setItemNote(onion, KACHA, { rating: 'good', note: '' });
    const question = await shops.question();
    expect(question?.shop).toEqual({ key: KACHA, name: 'Kacha Bazar', lastOn: '2026-12-10' });
    expect(question?.items.map(({ item }) => item.id).sort()).toEqual([salt, rice, eggs].sort());
    expect(question?.items[0]?.item.id).toBe(eggs);
    if (question == null) throw new Error('expected a question');

    await shops.answer(question, new Map([[eggs, { rating: 'avoid', note: 'cracked' }]]));
    expect((await shops.hints(KACHA, [eggs, salt])).get(eggs)?.note).toEqual({ rating: 'avoid', note: 'cracked' });
    expect(await shops.question()).toBeNull();
    await shops.undoAnswer(question);
    expect((await shops.hints(KACHA, [eggs])).get(eggs)?.note ?? null).toBeNull();
    expect((await shops.hints(KACHA, [onion])).get(onion)?.note).toMatchObject({ rating: 'good' });

    await shops.answer(question, new Map());
    await id('salt', 11);
    expect(await shops.question()).toBeNull();
    await buy('salt', 11, 'City Super Shop', null);
    expect((await shops.question())?.shop.key).toBe(CITY);
    now = new Date(2026, 11, 14, 10);
    expect(await shops.question()).toBeNull();
  });

  it('asks about the rest at the next shopping, not again for the same one', async () => {
    for (const text of ['onion', 'salt', 'rice', 'eggs']) await buy(text, 10, 'Kacha Bazar', null);
    const first = await shops.question();
    expect(first?.items).toHaveLength(3);
    if (first === null) throw new Error('expected a question');
    await shops.answer(first, new Map());
    expect(await shops.question()).toBeNull();
    for (const text of ['onion', 'salt', 'rice', 'eggs']) await buy(text, 11, 'Kacha Bazar', null);
    expect((await shops.question())?.items).toHaveLength(1);
  });

  it('asks nothing without a shop, and refuses a wrong answer whole', async () => {
    const row = await shopping.add('onion');
    if (row.status !== 'added') throw new Error('expected a new row');
    await shopping.tick(row.rowId);
    await shopping.finish();
    expect(await shops.question()).toBeNull();
    const salt = await buy('salt', 1, 'Kacha Bazar', null);
    const question = await shops.question();
    if (question === null) throw new Error('expected a question');
    await expect(shops.answer(question, new Map([[salt, { rating: 'bad', note: '' }]]))).rejects.toThrow();
    expect(await shops.question()).toEqual(question);
  });

  it('lists what went up and down against its usual price (D-312)', async () => {
    const onion = [5_000, 5_000, 5_000, 8_000];
    const rice = [30_000, 30_000, 30_000, 20_000];
    for (const [index, paid] of onion.entries()) await buy('onion 1 kg', index + 1, 'Kacha Bazar', paid);
    for (const [index, paid] of rice.entries()) await buy('rice 5 kg', index + 1, 'Kacha Bazar', paid);
    const milk = await buy('milk 1 l', 5, 'Kacha Bazar', 9_000);
    const list = await shops.prices();
    expect(list.up).toMatchObject([{ item: { builtinKey: 'onion' }, prices: { fromUsualMinor: 3_000 } }]);
    expect(list.down).toMatchObject([{ prices: { fromUsualMinor: -2_000 } }]);
    expect(list.all[0]?.item.id).toBe(milk);
    expect(list).toMatchObject({ few: 1, today: '2026-12-05' });
    now = new Date(2027, 2, 10, 10);
    expect(await shops.prices()).toMatchObject({ up: [], down: [] });
  });
});
