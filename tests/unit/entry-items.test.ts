import { amountAfterItems, entryItemsSchema, mainItemCategory, readItemDraft, sameItems, type EntryItem } from '@/domain/transaction/entry-items';
import { groupPastItems, offerPastItems, type PastLine } from '@/domain/transaction/past-items';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

const item = (id: string, totalMinor: number, categoryId: string | null = null): EntryItem => ({
  id,
  name: id,
  quantity: null,
  totalMinor,
  categoryId,
  itemKind: null,
  categorySource: null,
});

describe('typed items (D-271, D-272)', () => {
  it('reads a draft in either digits and names what is missing', () => {
    expect(readItemDraft({ name: '  Green   tea ', quantity: '১.৫', amount: '১২০' }).values).toEqual({ name: 'Green tea', quantity: 1.5, totalMinor: 12_000 });
    expect([...readItemDraft({ name: ' ', quantity: 'two', amount: '0' }).problems]).toEqual(['name', 'quantity', 'amount']);
    expect(readItemDraft({ name: 'Tea', quantity: '0', amount: '5' }).values).toBeNull();
    expect(readItemDraft({ name: 'Tea', quantity: '', amount: '-5' }).values).toBeNull();
  });

  it('lets the amount follow the items until the user types another', () => {
    const [tea, rice] = [item('tea', 5_000), item('rice', 40_050)];
    expect(amountAfterItems('', [], [tea])).toBe('50');
    expect(amountAfterItems('50', [tea], [tea, rice])).toBe('450.50');
    expect(amountAfterItems('50', [tea], [])).toBe('');
    expect(amountAfterItems('500', [tea], [tea, rice])).toBe('500');
    expect(amountAfterItems('500', [], [tea])).toBe('500');
  });

  it('finds the category most of the money went to', () => {
    expect(mainItemCategory([item('a', 100), item('b', 5)])).toBeNull();
    expect(mainItemCategory([item('a', 100, 'x'), item('b', 60, 'y'), item('c', 60, 'y'), item('d', 900)])).toBe('y');
  });

  it('compares what the user sees, not how a category was found', () => {
    const a = item('a', 100, 'x');
    expect(sameItems([a], [{ ...a, categorySource: 'user' }])).toBe(true);
    expect(sameItems([a], [{ ...a, categoryId: null }])).toBe(false);
    expect(sameItems([a, item('b', 1)], [item('b', 1), a])).toBe(false);
  });

  it('refuses items that come to more than an amount can be', () => {
    const { id: _id, ...input } = item('a', MAX_AMOUNT_MINOR);
    expect(entryItemsSchema.safeParse([input]).success).toBe(true);
    expect(entryItemsSchema.safeParse([input, input]).success).toBe(false);
  });
});

describe('items bought before (D-273)', () => {
  const line = (name: string, boughtOn: string, totalMinor: number, merchant: string | null = null, categoryId: string | null = null): PastLine => ({
    name,
    quantity: null,
    totalMinor,
    categoryId,
    itemKind: null,
    boughtOn,
    merchant,
    basketId: boughtOn,
    itemId: null,
  });
  const past = groupPastItems([
    line('Eggs', '2026-12-20', 16_000, 'Shwapno Ltd'),
    line('Milk', '2026-12-19', 9_000, 'Agora'),
    line('eggs', '2026-12-10', 14_500, 'Agora', 'cat_groceries'),
    line('Soap', '2026-12-09', 6_000, 'Agora'),
    line('Soap', '2026-12-09', 6_500, 'Agora'),
    line('Duck eggs', '2026-12-01', 20_000),
    line('***', '2026-12-01', 1),
  ]);
  const offer = (text: string, merchant = '', taken: string[] = []) => offerPastItems(past, { text, merchant, taken, today: '2026-12-28', limit: 6 });

  it('keeps one item per name, with its last price, days and category', () => {
    expect(past.map(({ key, name, totalMinor, days, categoryId }) => [key, name, totalMinor, days.length, categoryId])).toEqual([
      ['eggs', 'Eggs', 16_000, 2, 'cat_groceries'],
      ['milk', 'Milk', 9_000, 1, null],
      ['soap', 'Soap', 6_000, 1, null],
      ['duck eggs', 'Duck eggs', 20_000, 1, null],
    ]);
  });

  it('offers what this shop sells first, at its own last price', () => {
    expect(offer('').map(({ key }) => key)).toEqual(['eggs', 'milk', 'soap', 'duck eggs']);
    expect(offer('', 'AGORA')[0]).toMatchObject({ key: 'eggs', totalMinor: 14_500, atShop: true });
    expect(offer('', 'Shwapno').map(({ key, atShop }) => [key, atShop])[1]).toEqual(['milk', false]);
  });

  it('matches the start of a word and a likely misspelling, and leaves out what is on the entry', () => {
    expect(offer('egg').map(({ key }) => key)).toEqual(['eggs', 'duck eggs']);
    expect(offer('egg', '', ['EGGS']).map(({ key }) => key)).toEqual(['duck eggs']);
    expect(offer('zzz')).toEqual([]);
  });
});
