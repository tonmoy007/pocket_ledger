import { itemPrices, type PricedPurchase } from '@/domain/shopping/item-prices';
import { priceHint, shopBook } from '@/domain/shopping/shops';

let id = 0;
const bought = (boughtOn: string, merchantKey: string, perKg: number): PricedPurchase => ({
  id: String(++id), lineId: null, printed: null, priceChecked: false, boughtOn, amount: { base: 1000, unit: 'kg' }, paidMinor: perKg, merchant: merchantKey.toUpperCase(), merchantKey,
});

describe('price hints (D-307, D-308)', () => {
  const list = [bought('2026-12-01', 'a', 5_000), bought('2026-12-10', 'b', 6_000)];

  it('names the cheaper shop, or says it is this one', () => {
    const prices = itemPrices(list, '2026-12-20');
    expect(priceHint(prices, 'a')).toEqual({ kind: 'cheapest' });
    expect(priceHint(prices, 'b')).toEqual({ kind: 'elsewhere', merchant: 'A', lessMinor: 1_000 });
    expect(priceHint(prices, 'c')).toBeNull();
    expect(priceHint(null, 'a')).toBeNull();
  });

  it('never recommends a shop marked Avoid, also when it is cheaper', () => {
    const prices = itemPrices(list, '2026-12-20', new Set(['a']));
    expect(prices?.cheapest).toMatchObject({ merchantKey: 'b' });
    expect(priceHint(prices, 'a')).toEqual({ kind: 'last', priceMinor: 5_000, date: '2026-12-01' });
    expect(itemPrices(list, '2026-12-20', new Set(['a', 'b']))?.cheapest).toBeNull();
  });

  it('only gives the last price when it is old', () => {
    const prices = itemPrices([bought('2026-09-01', 'a', 5_000), bought('2026-12-10', 'b', 6_000), bought('2026-12-11', 'c', 8_000)], '2026-12-20');
    expect(priceHint(prices, 'a')).toMatchObject({ kind: 'last' });
    expect(priceHint(prices, 'c')).toMatchObject({ kind: 'elsewhere', merchant: 'B' });
  });
});

describe('shopBook (D-305)', () => {
  const book = shopBook(
    [{ merchantKey: 'kb', shopKey: 'kacha', shopName: 'Kacha Bazar' }],
    [
      { itemId: 'i', shopKey: 'kb', rating: 'avoid', note: null },
      { itemId: 'i', shopKey: 'kacha', rating: 'good', note: 'dry' },
      { itemId: 'j', shopKey: 'kb', rating: 'avoid', note: null },
    ],
    [{ shopKey: 'kb', note: 'Cash only' }],
  );

  it('reads a joined name as its shop and leaves the rest alone', () => {
    expect(book.resolve({ merchant: 'KB', merchantKey: 'kb' })).toEqual({ merchant: 'Kacha Bazar', merchantKey: 'kacha' });
    expect(book.resolve({ merchant: null, merchantKey: null })).toEqual({ merchant: null, merchantKey: null });
  });

  it('lets the note of the shop itself win, and shows one of the other name otherwise', () => {
    expect(book.notesOf('i').get('kacha')).toEqual({ rating: 'good', note: 'dry' });
    expect([...book.avoidOf('i')]).toEqual([]);
    expect([...book.avoidOf('j')]).toEqual(['kacha']);
    expect(book.noteOf('kacha')).toBe('Cash only');
    expect(book.notesOf('none').size).toBe(0);
  });
});
