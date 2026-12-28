import type { ItemAmount } from '@/domain/shopping/amount';
import { itemPrices, medianMinor, type PricedPurchase } from '@/domain/shopping/item-prices';

const TODAY = '2026-12-28';
const kg = (n: number): ItemAmount => ({ base: n * 1000, unit: 'kg' });
let id = 0;
const bought = (boughtOn: string, paidMinor: number | null, merchant: string | null = 'Kacha Bazar', more: Partial<PricedPurchase> = {}): PricedPurchase => ({
  id: `p${++id}`,
  lineId: `l${id}`,
  boughtOn,
  amount: kg(1),
  paidMinor,
  merchant,
  merchantKey: merchant?.toLowerCase() ?? null,
  printed: 'Onion',
  priceChecked: false,
  ...more,
});

describe('item prices (D-301 to D-303)', () => {
  it('takes the middle price as the usual one and compares the last with it', () => {
    expect([medianMinor([5]), medianMinor([1, 9, 3]), medianMinor([1, 2, 4, 9]), medianMinor([1, 2])]).toEqual([5, 3, 3, 2]);
    const prices = itemPrices([bought('2026-12-23', 5_800), bought('2026-11-02', 7_800), bought('2026-10-01', 6_700)], TODAY);
    expect(prices).toMatchObject({ unit: 'kg', usualMinor: 6_700, fromUsualMinor: -900, last: { date: '2026-12-23', priceMinor: 5_800 }, odd: [] });
    expect(prices?.points.map((point) => point.date)).toEqual(['2026-10-01', '2026-11-02', '2026-12-23']);
  });

  it('calls a price within 5% the usual one', () => {
    const last = (paid: number) => itemPrices([bought('2026-10-01', 10_000), bought('2026-11-01', 10_000), bought('2026-12-01', 10_000), bought('2026-12-20', paid)], TODAY)?.fromUsualMinor;
    expect([last(10_500), last(10_501), last(9_500)]).toEqual([0, 501, -500]);
  });

  it('says nothing about usual or odd prices with fewer than three', () => {
    const prices = itemPrices([bought('2026-12-11', 47_000), bought('2026-12-23', 137_000, 'City Super Shop')], TODAY);
    expect(prices).toMatchObject({ usualMinor: null, fromUsualMinor: null, odd: [], cheapest: null });
    expect(prices?.points).toHaveLength(2);
    expect(itemPrices([bought('2026-12-11', null), bought('2026-12-11', 500, 'A', { amount: null })], TODAY)).toBeNull();
  });

  it('leaves prices of more than twice or less than half the usual one out, until they are checked', () => {
    const normal = [bought('2026-10-01', 10_000), bought('2026-11-01', 10_000), bought('2026-12-01', 10_000)];
    const odd = (paid: number, more: Partial<PricedPurchase> = {}) => itemPrices([...normal, bought('2026-12-20', paid, 'Kacha Bazar', { printed: 'Onion Seeds', ...more })], TODAY);
    expect([odd(20_000)?.odd.length, odd(20_001)?.odd.length, odd(5_000)?.odd.length, odd(4_999)?.odd.length]).toEqual([0, 1, 0, 1]);
    expect(odd(30_000)).toMatchObject({ last: { date: '2026-12-01' }, usualMinor: 10_000, odd: [{ priceMinor: 30_000, printed: 'Onion Seeds', ownName: true }] });
    expect(odd(30_000, { printed: 'ONION 1kg' })?.odd).toMatchObject([{ ownName: false }]);
    expect(odd(30_000, { lineId: null, printed: null })?.odd).toMatchObject([{ lineId: null, ownName: false }]);
    expect(odd(30_000, { priceChecked: true })).toMatchObject({ odd: [], last: { priceMinor: 30_000 } });
    // Half cheap and half dear: neither half is the odd one.
    expect(itemPrices([bought('2026-12-01', 1_000), bought('2026-12-02', 1_000), bought('2026-12-03', 9_000), bought('2026-12-04', 9_000)], TODAY)?.odd).toEqual([]);
  });

  it('looks back 12 months, and still shows the last price when all are older', () => {
    expect(itemPrices([bought('2025-12-27', 90_000), bought('2026-12-01', 10_000)], TODAY)?.points).toHaveLength(1);
    expect(itemPrices([bought('2024-05-01', 9_000), bought('2024-06-01', 10_000)], TODAY)).toMatchObject({ points: [{ date: '2024-06-01' }], usualMinor: null, cheapest: null });
  });

  it('names the cheapest shop by its latest price, not by an old or average one', () => {
    const prices = itemPrices(
      [
        bought('2026-11-01', 3_000 + 1_000, 'City Super Shop'),
        bought('2026-12-23', 5_800, 'City Super Shop'),
        bought('2026-12-19', 5_000),
        bought('2026-10-01', 4_500, 'Karim Store'),
        bought('2026-12-20', 4_200, null),
      ],
      TODAY,
    );
    expect(prices?.cheapest).toEqual({ merchantKey: 'kacha bazar', merchant: 'Kacha Bazar', priceMinor: 5_000, kind: 'cheapest' });
    expect(prices?.shops.map((shop) => [shop.merchant, shop.priceMinor, shop.times, shop.recent])).toEqual([
      [null, 4_200, 1, true],
      ['Kacha Bazar', 5_000, 1, true],
      ['City Super Shop', 5_800, 2, true],
      ['Karim Store', 4_500, 1, false],
    ]);
  });

  it('needs two shops of the last 60 days, and calls 5% no difference', () => {
    const with2 = (date: string, paid: number) => itemPrices([bought('2026-12-19', 10_000), bought(date, paid, 'Karim Store')], TODAY)?.cheapest;
    expect(with2('2026-10-29', 9_000)).toMatchObject({ merchant: 'Karim Store', kind: 'cheapest' });
    expect(with2('2026-10-28', 9_000)).toBeNull();
    expect(with2('2026-12-01', 10_500)).toMatchObject({ merchant: 'Kacha Bazar', kind: 'same' });
    expect(with2('2026-12-01', 10_501)).toMatchObject({ merchant: 'Kacha Bazar', kind: 'cheapest' });
  });

  it('makes one price of the lines of a day at one shop, and never mixes units', () => {
    const prices = itemPrices(
      [
        bought('2026-12-20', 17_000),
        bought('2026-12-20', 35_000, 'Kacha Bazar', { amount: kg(2) }),
        bought('2026-12-20', 19_000, 'Karim Store'),
        bought('2026-12-22', 9_000, 'Karim Store', { amount: { base: 1, unit: 'pack' } }),
        bought('2026-12-21', 9_500, 'Karim Store', { amount: { base: 500, unit: 'g' } }),
      ],
      TODAY,
    );
    expect(prices).toMatchObject({ unit: 'kg', points: [{ priceMinor: 17_333 }, { priceMinor: 19_000 }, { priceMinor: 19_000 }] });
    const packs = itemPrices([bought('2026-12-20', 100, 'A', { amount: { base: 1, unit: 'pack' } }), bought('2026-12-21', 150, 'B', { amount: { base: 1, unit: 'pack' } })], TODAY);
    expect(packs).toMatchObject({ rough: true, cheapest: null });
  });
});
