import { categoryPartsOf, editedParts, itemGroups, type CountedLine } from '@/domain/lines/category-parts';

const line = (categoryId: string | null, totalMinor: number, band: CountedLine['band'] = 'sure'): CountedLine => ({ categoryId, totalMinor, band });
const receipt = (totalMinor: number, lines: CountedLine[], extra: { taxMinor?: number; discountMinor?: number; roundingMinor?: number } = {}) => ({
  lines,
  taxMinor: null,
  discountMinor: null,
  roundingMinor: null,
  totalMinor,
  ...extra,
});

describe('categoryPartsOf (D-270)', () => {
  it('shares a discount by size and stays in whole taka when the receipt is', () => {
    expect(categoryPartsOf(90_000, 'food', receipt(90_000, [line('food', 60_000), line('home', 40_000)], { discountMinor: 10_000 }))).toEqual([
      { categoryId: 'food', amountMinor: 54_000 },
      { categoryId: 'home', amountMinor: 36_000 },
    ]);
  });

  it('counts unsure lines and money no line explains under the main category', () => {
    expect(categoryPartsOf(100_000, 'food', receipt(100_000, [line('home', 30_000), line('care', 20_000, 'unsure')]))).toEqual([
      { categoryId: 'food', amountMinor: 70_000 },
      { categoryId: 'home', amountMinor: 30_000 },
    ]);
  });

  it('counts whole when the lines cannot explain the total', () => {
    const whole = [{ categoryId: 'food', amountMinor: 10_000 }];
    expect(categoryPartsOf(10_000, 'food', receipt(10_000, []))).toEqual(whole);
    expect(categoryPartsOf(10_000, 'food', receipt(10_000, [line('home', 90_000)]))).toEqual(whole);
  });
});

describe('editedParts', () => {
  const saved = [
    { categoryId: 'food', amountMinor: 700 },
    { categoryId: 'home', amountMinor: 300 },
  ];
  it('moves only the own part to a new category, and a new amount changes that part', () => {
    expect(editedParts(saved, 'food', 'care', 1_000)).toEqual([{ categoryId: 'home', amountMinor: 300 }, { categoryId: 'care', amountMinor: 700 }]);
    expect(editedParts(saved, 'food', 'home', 1_000)).toEqual([{ categoryId: 'home', amountMinor: 1_000 }]);
    expect(editedParts(saved, 'food', 'food', 1_500)).toEqual([{ categoryId: 'home', amountMinor: 300 }, { categoryId: 'food', amountMinor: 1_200 }]);
    expect(editedParts([], null, 'food', 500)).toEqual([{ categoryId: 'food', amountMinor: 500 }]);
  });
});

describe('itemGroups', () => {
  const item = (id: string, categoryId: string | null, categoryBand: CountedLine['band'] = 'sure') => ({ id, categoryId, categoryBand });
  const items = [item('rice', 'food'), item('soap', 'home'), item('odd', 'care', 'unsure')];

  it('puts each item where it counts, largest category first', () => {
    const groups = itemGroups({
      amountMinor: 1_000,
      categoryId: 'food',
      categoryParts: [{ categoryId: 'home', amountMinor: 600 }, { categoryId: 'food', amountMinor: 400 }],
      receipts: [{ sharedWith: 0, items }],
    });
    expect(groups.map((group) => [group.categoryId, group.amountMinor, group.lines.map((entry) => entry.id)])).toEqual([
      ['home', 600, ['soap']],
      ['food', 400, ['rice', 'odd']],
    ]);
  });

  it('has one group when the entry counts whole', () => {
    expect(itemGroups({ amountMinor: 1_000, categoryId: 'food', categoryParts: [], receipts: [{ sharedWith: 1, items }] })).toEqual([
      { categoryId: 'food', amountMinor: 1_000, lines: items },
    ]);
  });
});
