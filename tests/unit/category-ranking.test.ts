import type { Category } from '@/domain/category/category';
import { guessIcon, matchesSearch, rankCategories } from '@/domain/category/category-ranking';
import { CATEGORY_ICONS } from '@/domain/category/category-style';

const TODAY = '2026-12-09';

function category(id: string, overrides: Partial<Category> = {}): Category {
  return { id, name: id, icon: 'cart', color: '#2A9D8F', type: 'expense', isDefault: false, pinned: false, ...overrides };
}

const ids = (list: readonly Category[]) => list.map((item) => item.id);

describe('rankCategories', () => {
  const list = [category('a'), category('b'), category('c'), category('d')];

  it('keeps the user order when nothing was used', () => {
    expect(ids(rankCategories(list, [], TODAY))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('puts the most used first, ties in the user order', () => {
    const usage = [
      { categoryId: 'c', uses: 5, lastUsed: '2026-10-01' },
      { categoryId: 'd', uses: 2, lastUsed: '2026-10-01' },
      { categoryId: 'b', uses: 2, lastUsed: '2026-10-01' },
    ];
    expect(ids(rankCategories(list, usage, TODAY))).toEqual(['c', 'b', 'd', 'a']);
  });

  it('gives use in the last week extra weight', () => {
    const usage = [
      { categoryId: 'a', uses: 4, lastUsed: '2026-10-01' },
      { categoryId: 'b', uses: 2, lastUsed: '2026-12-02' },
    ];
    expect(ids(rankCategories(list, usage, TODAY)).slice(0, 2)).toEqual(['b', 'a']);
  });

  it('puts pinned categories first in the user order, whatever their use', () => {
    const pinned = [category('a'), category('b', { pinned: true }), category('c'), category('d', { pinned: true })];
    const usage = [{ categoryId: 'a', uses: 50, lastUsed: TODAY }];
    expect(ids(rankCategories(pinned, usage, TODAY))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('ignores usage of categories that are not listed', () => {
    expect(ids(rankCategories(list, [{ categoryId: 'zzz', uses: 9, lastUsed: TODAY }], TODAY))).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('matchesSearch', () => {
  it('matches word starts in any of the names, any case', () => {
    expect(matchesSearch('gro', ['Groceries', 'বাজার'])).toBe(true);
    expect(matchesSearch('বা', ['Groceries', 'বাজার'])).toBe(true);
    expect(matchesSearch('ROC', ['Groceries'])).toBe(false);
    expect(matchesSearch('eat out', ['Eating out'])).toBe(true);
    expect(matchesSearch('  ', ['anything'])).toBe(true);
  });
});

describe('guessIcon', () => {
  it('guesses from English, Bangla and Banglish words', () => {
    expect(guessIcon('Gym')).toBe('dumbbell');
    expect(guessIcon('রিকশা ভাড়া')).toBe('rickshaw');
    expect(guessIcon('bazar')).toBe('cart');
    expect(guessIcon('Mobile recharge')).toBe('cellphone');
    expect(guessIcon('House rent')).toBe('home');
    expect(guessIcon('Xyzzy')).toBeNull();
  });

  it('only ever guesses icons the picker offers', () => {
    for (const name of ['gym', 'chA', 'medicine', 'zakat', 'Upwork', 'petrol', 'gas station']) {
      const icon = guessIcon(name);
      expect(icon === null || (CATEGORY_ICONS as readonly string[]).includes(icon)).toBe(true);
    }
  });
});
