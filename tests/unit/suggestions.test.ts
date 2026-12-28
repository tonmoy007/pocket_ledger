import { detectLine, type DetectContext } from '@/domain/lines/detector';
import { buildItemHistory, likeEarlierNames, type HistoryLine } from '@/domain/lines/history';
import { predictLearned, trainLearnedModel } from '@/domain/lines/learned';
import { rankTyped } from '@/domain/suggest/name-match';
import { groupPastItems, offerPastItems, type PastLine } from '@/domain/transaction/past-items';
import { offerDescriptions, offerPayees, usualWallet, type PastEntryText } from '@/domain/transaction/past-texts';

const TODAY = '2026-12-28';

describe('matching what is typed (D-274)', () => {
  it('ranks the name, its start, its words in any order, then a misspelling', () => {
    const names = ['chicken breast fillet'];
    expect(rankTyped(names, 'Chicken Breast Fillet')).toBe(0);
    expect(rankTyped(names, 'chick')).toBe(1);
    expect(rankTyped(names, 'fil chi')).toBe(2);
    expect(rankTyped(names, 'chiken')).toBe(3);
    expect(rankTyped(names, 'beef')).toBeNull();
    expect(rankTyped(names, ' ')).toBe(0);
  });

  it('finds an item by any of its names', () => {
    expect(rankTyped(['egg', 'ডিম', 'dim'], 'ডি')).toBe(1);
  });
});

describe('payees and descriptions (D-275)', () => {
  const entry = (merchant: string | null, date: string, more: Partial<PastEntryText> = {}): PastEntryText => ({ merchant, date, description: null, categoryId: null, moneyPlaceId: null, ...more });
  const query = { text: '', today: TODAY, categoryId: null, limit: 6 };

  it('offers payees used often and lately, once each, as last written', () => {
    const entries = [
      entry('SHWAPNO', '2026-12-27'),
      entry('Uber', '2026-12-26'),
      entry('Shwapno Ltd.', '2026-12-20'),
      entry('Uber', '2026-12-19'),
      entry('Uber', '2026-12-18'),
      entry('Once only', '2026-12-17'),
      ...Array.from({ length: 4 }, () => entry('Old gym', '2025-12-01')),
    ];
    expect(offerPayees(entries, query)).toEqual(['Uber', 'SHWAPNO', 'Old gym']);
    expect(offerPayees(entries, { ...query, text: 'onc' })).toEqual(['Once only']);
    expect(offerPayees(entries, { ...query, text: 'shwpano' })).toEqual([]);
    expect(offerPayees(entries, { ...query, text: 'shwapn' })).toEqual(['SHWAPNO']);
    // Nothing is offered once the field already says it.
    expect(offerPayees(entries, { ...query, text: 'Shwapno' })).toEqual([]);
  });

  it('puts payees of the chosen category first', () => {
    const entries = [entry('Uber', '2026-12-27'), entry('Uber', '2026-12-26'), entry('Lazz Pharma', '2026-12-20', { categoryId: 'cat_health' })];
    expect(offerPayees(entries, { ...query, categoryId: 'cat_health' })[0]).toBe('Lazz Pharma');
  });

  it('puts what was written for this payee first, also when written once', () => {
    const entries = [
      entry(null, '2026-12-27', { description: 'Lunch' }),
      entry(null, '2026-12-26', { description: 'lunch' }),
      entry('Uber', '2026-11-01', { description: 'Office' }),
      entry('Pathao', '2026-12-25', { description: 'Parcel' }),
    ];
    expect(offerDescriptions(entries, { ...query, merchant: 'uber' })).toEqual(['Office', 'Lunch']);
    expect(offerDescriptions(entries, { ...query, merchant: '' })).toEqual(['Lunch']);
  });

  it('knows the usual wallet of a payee only when most of the latest entries agree', () => {
    const paid = (...ids: string[]) => ids.map((moneyPlaceId) => entry('Uber', '2026-12-20', { moneyPlaceId }));
    expect(usualWallet(paid('bkash', 'bkash', 'cash'), 'UBER')).toBe('bkash');
    expect(usualWallet(paid('bkash', 'cash'), 'Uber')).toBeNull();
    expect(usualWallet(paid('bkash'), 'Uber')).toBeNull();
    expect(usualWallet(paid('cash', 'cash', 'cash', 'bkash', 'bkash', 'bkash', 'bkash'), 'Uber')).toBe('cash');
    expect(usualWallet(paid('bkash', 'bkash'), '')).toBeNull();
  });
});

describe('the next item (D-276)', () => {
  const line = (name: string, boughtOn: string, basketId: string, more: Partial<PastLine> = {}): PastLine => ({
    name,
    quantity: null,
    totalMinor: 10_000,
    categoryId: null,
    itemKind: null,
    merchant: null,
    itemId: null,
    boughtOn,
    basketId,
    ...more,
  });
  const keys = (past: ReturnType<typeof groupPastItems>, more: Partial<Parameters<typeof offerPastItems>[1]> = {}) =>
    offerPastItems(past, { text: '', merchant: '', taken: [], today: TODAY, limit: 6, ...more }).map(({ key }) => key);

  it('knows the names of one item as one offer, found by each', () => {
    const owners = new Map([['egg', 'i1'], ['ডিম', 'i1'], ['dim', 'i1']]);
    const past = groupPastItems([line('ডিম', '2026-12-20', 'b2'), line('Egg', '2026-12-10', 'b1', { categoryId: 'cat_groceries' }), line('EGG BROWN 12P', '2026-12-01', 'b0', { itemId: 'i1' })], owners);
    expect(past.map(({ name, categoryId, days }) => [name, categoryId, days.length])).toEqual([['ডিম', 'cat_groceries', 2], ['EGG BROWN 12P', null, 1]]);
    expect(keys(past, { text: 'dim' })).toEqual(['ডিম', 'egg brown 12p']);
    // Already on the entry under another name.
    expect(keys(past, { taken: ['egg'] })).toEqual([]);
  });

  it('puts first what is usually bought with what is on the entry', () => {
    const past = groupPastItems([
      line('Rice', '2026-12-26', 'b4'),
      line('Rice', '2026-12-20', 'b3'),
      line('Shampoo', '2026-12-19', 'b2'),
      line('Conditioner', '2026-12-19', 'b2'),
    ]);
    expect(keys(past)[0]).toBe('rice');
    expect(keys(past, { taken: ['shampoo'] })[0]).toBe('conditioner');
  });

  it('holds back what was just bought and is only bought now and then', () => {
    const monthly = ['2026-12-26', '2026-11-26', '2026-10-26', '2026-09-26'].map((day) => line('Detergent', day, day));
    const past = groupPastItems([...monthly, line('Milk', '2026-12-10', 'x')]);
    expect(keys(past)).toEqual(['milk', 'detergent']);
    expect(keys(past, { today: '2027-01-24' })).toEqual(['detergent', 'milk']);
  });
});

describe('the category of an item (D-277)', () => {
  const past = (name: string, more: Partial<HistoryLine> = {}): HistoryLine => ({ name, categoryId: null, itemKind: null, categorySource: null, entryCategoryId: null, itemId: null, ...more });
  const chosen = (name: string, categoryId: string) => past(name, { categoryId, categorySource: 'user' });
  const allowed = new Set(['cat_groceries', 'cat_household', 'cat_personal_care', 'cat_education']);
  const detect = (name: string, lines: readonly HistoryLine[], { owners = new Map<string, string>(), forgotten = new Set<string>(), ...more }: Partial<DetectContext> & { owners?: Map<string, string>; forgotten?: Set<string> } = {}) =>
    detectLine(
      { id: 'x', name, totalMinor: null },
      { allowed, memory: new Map(), learned: null, shopType: null, fallbackCategoryId: '', history: buildItemHistory(lines, owners, [], forgotten), ...more },
    );

  it('follows the last choice for the name or another name of the item, over the word list', () => {
    const lines = [chosen('Rice', 'cat_household'), chosen('Rice', 'cat_education')];
    expect(detect('rice', lines)).toMatchObject({ categoryId: 'cat_household', source: 'memory', band: 'sure' });
    expect(detect('চাল', lines, { owners: new Map([['rice', 'i'], ['চাল', 'i']]) })).toMatchObject({ categoryId: 'cat_household' });
    expect(detect('7up', [chosen('7up', 'cat_household')])).toMatchObject({ categoryId: 'cat_household' });
  });

  it('forgets what the user made it forget, and skips a category that is gone', () => {
    expect(detect('zxqv', [chosen('zxqv', 'cat_household')], { forgotten: new Set(['zxqv']) }).source).toBe('fallback');
    expect(detect('zxqv', [chosen('zxqv', 'cat_removed')]).source).toBe('fallback');
  });

  it('never learns from its own guesses', () => {
    expect(detect('zxqv', [past('zxqv', { categoryId: 'cat_household', categorySource: 'learned' })]).source).toBe('fallback');
  });

  it('uses the entry an item was left under when nothing else is known', () => {
    expect(detect('zxqv', [past('zxqv', { entryCategoryId: 'cat_education' })])).toMatchObject({ categoryId: 'cat_education', band: 'sure' });
    expect(detect('rice', [past('rice', { entryCategoryId: 'cat_education' })]).source).toBe('list');
  });

  it('guesses from names with words in common, and stays out when they disagree', () => {
    const history = buildItemHistory([chosen('Zorba refill', 'cat_education'), chosen('Blue zorba', 'cat_education'), chosen('Kwix pads', 'cat_household'), chosen('Kwix gel', 'cat_personal_care')], new Map(), [], new Set());
    expect(likeEarlierNames(history, 'zorba', allowed)).toMatchObject({ categoryId: 'cat_education', sure: true });
    expect(likeEarlierNames(history, 'zorba black large set', allowed)).toMatchObject({ categoryId: 'cat_education', sure: false });
    expect(likeEarlierNames(history, 'kwix', allowed)).toBeNull();
    expect(likeEarlierNames(history, 'umbrella', allowed)).toBeNull();
  });

  it('says nothing about a name made of letters it has never seen together', () => {
    const model = trainLearnedModel([
      { key: 'soybean oil', categoryId: 'cat_groceries', weight: 3 },
      { key: 'rice miniket', categoryId: 'cat_groceries', weight: 3 },
      { key: 'dettol soap', categoryId: 'cat_personal_care', weight: 1 },
    ]);
    for (const name of ['umbrella', 'charger cable', 'notebook']) expect(predictLearned(model, name)).toBeNull();
    expect(predictLearned(model, 'soyabean oil')?.categoryId).toBe('cat_groceries');
  });
});
