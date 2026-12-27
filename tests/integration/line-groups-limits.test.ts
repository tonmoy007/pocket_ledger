import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { DEFAULT_ALERTS } from '@/domain/limits/alert-levels';
import type { LimitInput } from '@/domain/limits/limits';
import { createCategoryService } from '@/services/category-service';
import { createGroupService, GroupError, type GroupService } from '@/services/group-service';
import { createLimitService, LimitError, type LimitService } from '@/services/limit-service';
import { createLineCategoryService, type LineCategoryService } from '@/services/line-category-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

/** Thursday 10 December 2026, noon local. */
const START = new Date(2026, 11, 10, 12, 0, 0).getTime();
const MONDAY = 1;

async function code(task: Promise<unknown>): Promise<string> {
  try {
    await task;
  } catch (error) {
    if (error instanceof GroupError || error instanceof LimitError) return error.code;
    if (error instanceof Error && 'code' in error) return String((error as { code: unknown }).code);
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('groups, learned lines and limits', () => {
  let db: TestDatabase;
  let tick: number;
  let ids: number;
  let groups: GroupService;
  let lines: LineCategoryService;
  let limits: LimitService;
  let dayOffset: number;
  const clock = () => new Date(START + dayOffset * 86_400_000 + 1000 * tick++);
  const newId = () => `id-${++ids}`;

  const spend = (id: string, categoryId: string, amountMinor: number, date: string, deleted = false) =>
    db.executor.run(
      `INSERT INTO transactions (id, type, amount_minor, category_id, transaction_date, source, created_at, updated_at, deleted_at)
       VALUES (?, 'expense', ?, ?, ?, 'manual', 'x', 'x', ?)`,
      [id, amountMinor, categoryId, date, deleted ? 'x' : null],
    );

  const limit = (overrides: Partial<LimitInput> = {}): LimitInput => ({
    id: 'lim-food',
    scope: 'category',
    targetId: 'cat_food',
    period: 'month',
    amountMinor: 1_000_000,
    alerts: { ...DEFAULT_ALERTS },
    expectedUpdatedAt: null,
    ...overrides,
  });

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    tick = 0;
    ids = 0;
    dayOffset = 0;
    await initializeSchema(db.executor, clock);
    groups = createGroupService({ db: db.executor, clock });
    lines = createLineCategoryService({ db: db.executor, newId, clock });
    limits = createLimitService({ db: db.executor, newId, clock });
  });

  afterEach(() => db.close());

  describe('groups (D-103)', () => {
    it('lists the seven groups and Earnings with their categories', async () => {
      const listed = await groups.listWithCategories();
      expect(listed.map((entry) => entry.group.id)).toEqual(['grp_food', 'grp_home', 'grp_health', 'grp_move', 'grp_family', 'grp_life', 'grp_other', 'grp_earnings']);
      expect(listed[0]?.categories.map((category) => category.id)).toEqual(['cat_food', 'cat_groceries']);
      expect(listed[3]?.categories.map((category) => category.id)).toEqual(['cat_transportation', 'cat_eating_out']);
      expect(listed.flatMap((entry) => entry.categories).some((category) => category.id === 'cat_untracked')).toBe(false);
    });

    it('renames, reorders, moves a category and adds a group, up to twelve', async () => {
      const [food] = await groups.listGroups();
      if (food === undefined) throw new Error('no groups');
      await groups.rename({ id: food.id, name: '  Bazaar  ', expectedUpdatedAt: food.updatedAt });
      expect((await groups.listGroups())[0]?.name).toBe('Bazaar');
      expect(await code(groups.rename({ id: food.id, name: 'Other', expectedUpdatedAt: food.updatedAt }))).toBe('CHANGED_ELSEWHERE');
      const fresh = (await groups.listGroups())[0];
      expect(await code(groups.rename({ id: food.id, name: 'lifestyle', expectedUpdatedAt: fresh?.updatedAt }))).toBe('NAME_TAKEN');

      const order = (await groups.listGroups()).map((group) => group.id).reverse();
      await groups.reorder(order);
      expect((await groups.listGroups()).map((group) => group.id)).toEqual(order);
      expect(await code(groups.reorder(order.slice(1)))).toBe('INVALID_INPUT');

      await groups.moveCategory({ categoryId: 'cat_eating_out', groupId: 'grp_food' });
      expect((await groups.categoryGroups()).get('cat_eating_out')).toBe('grp_food');
      expect(await code(groups.moveCategory({ categoryId: 'cat_untracked', groupId: 'grp_food' }))).toBe('NOT_FOUND');

      for (let index = 0; index < 4; index += 1) await groups.add({ id: `g${index}`, name: `Group ${index}` });
      expect((await groups.listGroups())).toHaveLength(12);
      expect(await code(groups.add({ id: 'g-more', name: 'One more' }))).toBe('TOO_MANY');
      expect((await groups.add({ id: 'g0', name: 'Group 0' })).id).toBe('g0');
    });

    it('puts a new category in the group it is created from, else Other or Earnings', async () => {
      const categories = createCategoryService({ db: db.executor, newId, clock });
      await categories.create({ id: 'gym', name: 'Gym', icon: 'dumbbell', color: '#2A9D8F', type: 'expense', groupId: 'grp_health' });
      await categories.create({ id: 'tips', name: 'Tips', icon: 'cash', color: '#2A9D8F', type: 'income' });
      await categories.create({ id: 'misc', name: 'Misc', icon: 'cash', color: '#2A9D8F', type: 'expense' });
      const map = await groups.categoryGroups();
      expect([map.get('gym'), map.get('tips'), map.get('misc')]).toEqual(['grp_health', 'grp_earnings', 'grp_other']);
      expect(await code(categories.create({ id: 'x', name: 'X', icon: 'cash', color: '#2A9D8F', type: 'expense', groupId: 'nope' }))).toBe('INVALID_INPUT');
    });
  });

  describe('learned lines (D-108) and shops (D-119)', () => {
    it('remembers a fix and uses it first next time; forgetting can be undone', async () => {
      const before = await lines.prepare();
      const scan = [{ id: 'l1', name: 'Miniket Rice 5KG', totalMinor: 50_000 }];
      expect(before.detect(scan, { shopType: null, fallbackCategoryId: 'cat_other' }).get('l1')).toMatchObject({ source: 'list', categoryId: 'cat_groceries' });

      expect(await lines.learn([{ name: 'MINIKET RICE 25 KG', categoryId: 'cat_family', itemKind: 'rice_grains' }, { name: '12345', categoryId: 'cat_food', itemKind: null }])).toBe(1);
      const after = await lines.prepare();
      expect(after.detect(scan, { shopType: null, fallbackCategoryId: 'cat_other' }).get('l1')).toMatchObject({ source: 'memory', categoryId: 'cat_family' });

      await lines.learn([{ name: 'Miniket rice', categoryId: 'cat_groceries', itemKind: null }]);
      const [alias] = await lines.listLearned();
      expect(alias).toMatchObject({ aliasKey: 'miniket rice', categoryId: 'cat_groceries', itemKind: 'rice_grains', useCount: 2 });
      if (alias === undefined) throw new Error('no alias');

      await lines.forget(alias.id);
      expect(await lines.listLearned()).toEqual([]);
      expect(await lines.restore(alias.id)).toBe(true);
      expect(await lines.listLearned()).toHaveLength(1);
      await lines.forget(alias.id);
      await lines.learn([{ name: 'miniket rice', categoryId: 'cat_food', itemKind: null }]);
      expect(await lines.restore(alias.id)).toBe(false);
    });

    it('does not offer a hidden category from memory', async () => {
      await lines.learn([{ name: 'gift wrap', categoryId: 'cat_entertainment', itemKind: null }]);
      await db.executor.run(`UPDATE categories SET deleted_at = 'x' WHERE id = 'cat_entertainment'`);
      const detector = await lines.prepare();
      expect(detector.allowed.has('cat_entertainment')).toBe(false);
      expect(detector.detect([{ id: 'a', name: 'Gift Wrap', totalMinor: 100 }], { shopType: null, fallbackCategoryId: 'cat_other' }).get('a')?.source).toBe('fallback');
    });

    it('remembers a shop by BIN, phone and printed name', async () => {
      await lines.rememberShop({ merchant: 'Karim Bhai', ids: { bin: '123456789', phone: '01711123456' }, printedName: 'M/S Karim Traders' });
      await lines.rememberShop({ merchant: 'Karim Store', ids: { bin: '123456789', phone: null }, printedName: null });
      const shops = await lines.listShops();
      expect(shops.find((shop) => shop.kind === 'bin')).toMatchObject({ merchant: 'Karim Store', useCount: 2 });
      const detector = await lines.prepare();
      expect(detector.readShop('Some header\nBIN: 123456789', null)).toMatchObject({ merchant: 'Karim Store', source: 'memory' });
      expect(detector.readShop('Hello\nMob 01711-123456', null)).toMatchObject({ merchant: 'Karim Bhai', source: 'memory' });
    });

    it('knows the category a shop is usually filed under', async () => {
      for (const [id, category] of [['t1', 'cat_groceries'], ['t2', 'cat_groceries'], ['t3', 'cat_food']] as const) {
        await db.executor.run(
          `INSERT INTO transactions (id, type, amount_minor, category_id, merchant, merchant_key, transaction_date, source, created_at, updated_at)
           VALUES (?, 'expense', 100, ?, 'Rahim Store', 'rahim store', '2026-12-01', 'manual', 'x', 'x')`,
          [id, category],
        );
      }
      expect(await lines.usualAtShop('RAHIM STORE')).toBe('cat_groceries');
      expect(await lines.usualAtShop('Nobody')).toBeNull();
    });
  });

  describe('limits (D-113 to D-118)', () => {
    it('saves one limit per target and period, edits it, and removes it with undo', async () => {
      await limits.save(limit());
      expect(await code(limits.save(limit({ id: 'other' })))).toBe('ALREADY_SET');
      await limits.save(limit({ id: 'lim-food-week', period: 'week', amountMinor: 300_000 }));
      expect(await code(limits.save(limit({ id: 'x', targetId: 'cat_salary' })))).toBe('NOT_FOUND');
      expect(await code(limits.save(limit({ id: 'x', scope: 'group', targetId: 'grp_earnings' })))).toBe('NOT_FOUND');
      expect(await code(limits.save(limit({ id: 'x', amountMinor: 0 })))).toBe('INVALID_INPUT');

      const saved = await limits.find('lim-food');
      if (saved === null) throw new Error('missing');
      await limits.save(limit({ amountMinor: 1_500_000, expectedUpdatedAt: saved.updatedAt }));
      expect((await limits.find('lim-food'))?.amountMinor).toBe(1_500_000);
      expect(await code(limits.save(limit({ amountMinor: 2, expectedUpdatedAt: saved.updatedAt })))).toBe('CHANGED_ELSEWHERE');

      const { undoId } = await limits.remove('lim-food');
      expect(await limits.find('lim-food')).toBeNull();
      await limits.undoRemove(undoId);
      expect(await limits.find('lim-food')).not.toBeNull();
      expect(await code(limits.undoRemove(undoId))).toBe('ALREADY_UNDONE');
    });

    it('counts live expenses of the period; a group counts its categories; Untracked only toward Other', async () => {
      await spend('a', 'cat_food', 100_000, '2026-12-02');
      await spend('b', 'cat_groceries', 50_000, '2026-12-03');
      await spend('c', 'cat_food', 70_000, '2026-11-30');
      await spend('d', 'cat_food', 90_000, '2026-12-04', true);
      await spend('e', 'cat_untracked', 20_000, '2026-12-05');
      await spend('f', 'cat_other', 10_000, '2026-12-05');
      await limits.save(limit());
      await limits.save(limit({ id: 'grp', scope: 'group', targetId: 'grp_food' }));
      await limits.save(limit({ id: 'oth', targetId: 'cat_other' }));
      const statuses = await limits.list(MONDAY);
      expect(statuses.map((status) => [status.limit.id, status.spentMinor])).toEqual([
        ['lim-food', 100_000],
        ['grp', 150_000],
        ['oth', 30_000],
      ]);
    });

    it('shows the meters an entry would move, category before group, without counting an edited entry twice', async () => {
      await spend('a', 'cat_food', 900_000, '2026-12-02');
      await limits.save(limit({ id: 'grp', scope: 'group', targetId: 'grp_food', amountMinor: 5_000_000 }));
      await limits.save(limit());
      const meters = await limits.meters({ parts: [{ categoryId: 'cat_food', amountMinor: 115_000 }], date: '2026-12-10', weekStart: MONDAY });
      expect(meters.map((meter) => [meter.limit.id, meter.pastByMinor, meter.tone])).toEqual([
        ['lim-food', 15_000, 'amber'],
        ['grp', 0, 'calm'],
      ]);
      const editing = await limits.meters({
        parts: [{ categoryId: 'cat_food', amountMinor: 900_000 }],
        date: '2026-12-10',
        saved: { date: '2026-12-02', parts: [{ categoryId: 'cat_food', amountMinor: 900_000 }] },
        weekStart: MONDAY,
      });
      expect(editing[0]?.percentAfter).toBe(90);
      // Saved in another month, it is not in this month's spending yet.
      const moved = await limits.meters({
        parts: [{ categoryId: 'cat_food', amountMinor: 50_000 }],
        date: '2026-12-10',
        saved: { date: '2026-11-02', parts: [{ categoryId: 'cat_food', amountMinor: 50_000 }] },
        weekStart: MONDAY,
      });
      expect(moved[0]?.percentAfter).toBe(95);
      // A mixed receipt moves each limit by its own part, and a group by all parts inside it (D-270).
      const mixed = await limits.meters({
        parts: [{ categoryId: 'cat_food', amountMinor: 50_000 }, { categoryId: 'cat_groceries', amountMinor: 30_000 }, { categoryId: 'cat_shopping', amountMinor: 20_000 }],
        date: '2026-12-10',
        weekStart: MONDAY,
      });
      expect(mixed.map((meter) => [meter.limit.id, meter.percentAfter])).toEqual([
        ['lim-food', 95],
        ['grp', 19],
      ]);
      expect(await limits.meters({ parts: [{ categoryId: 'cat_shopping', amountMinor: 1 }], date: '2026-12-10', weekStart: MONDAY })).toEqual([]);
    });

    it('fires each level once a period, shows one card, and puts it away', async () => {
      await limits.save(limit());
      expect(await limits.homeCard(MONDAY)).toBeNull();
      await spend('a', 'cat_food', 850_000, '2026-12-02');
      const close = await limits.homeCard(MONDAY);
      expect(close).toMatchObject({ level: 'close', percent: 85, pastByMinor: 0 });
      expect((await limits.homeCard(MONDAY))?.level).toBe('close');
      const fired = await db.executor.getAll('SELECT level FROM budget_alerts');
      expect(fired).toEqual([{ level: 'close' }]);

      await spend('b', 'cat_food', 165_000, '2026-12-09');
      expect(await limits.homeCard(MONDAY)).toMatchObject({ level: 'reached', pastByMinor: 15_000 });
      await limits.putAway('lim-food', '2026-12-01');
      expect(await limits.homeCard(MONDAY)).toBeNull();
    });

    it('re-arms a level when spend drops back below it', async () => {
      await limits.save(limit());
      await spend('a', 'cat_food', 850_000, '2026-12-02');
      await limits.homeCard(MONDAY);
      await limits.putAway('lim-food', '2026-12-01');
      await db.executor.run(`UPDATE transactions SET deleted_at = 'x' WHERE id = 'a'`);
      expect(await limits.homeCard(MONDAY)).toBeNull();
      expect(await db.executor.getAll('SELECT level FROM budget_alerts')).toEqual([]);
      await spend('b', 'cat_food', 820_000, '2026-12-03');
      expect((await limits.homeCard(MONDAY))?.level).toBe('close');
    });

    it('suggests the usual from three months, never for an essential, and says when there is not enough data', async () => {
      const food = { scope: 'category' as const, targetId: 'cat_food' };
      expect(await limits.usual(food, 'month', MONDAY)).toEqual({ status: 'not_enough_data' });
      await spend('s', 'cat_food', 400_000, '2026-09-03');
      await spend('o', 'cat_food', 620_000, '2026-10-12');
      await spend('n', 'cat_food', 510_000, '2026-11-20');
      expect(await limits.usual(food, 'month', MONDAY)).toEqual({ status: 'ready', usualMinor: 510_000, suggestedMinor: 550_000 });
      await spend('h', 'cat_healthcare', 400_000, '2026-09-03');
      expect(await limits.usual({ scope: 'category', targetId: 'cat_healthcare' }, 'month', MONDAY)).toEqual({ status: 'essential' });
    });
  });
});
