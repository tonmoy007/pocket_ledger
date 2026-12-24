import { basketEstimate, rowPrice, type PastPrice } from '@/domain/shopping/basket';

const past = (boughtOn: string, base: number | null, paidMinor: number | null, unit: 'l' | 'pack' = 'l'): PastPrice => ({ boughtOn, amount: base === null ? null : { base, unit }, paidMinor, rowId: null });
const row = (base: number | null) => ({ id: 'row', amount: base === null ? null : ({ base, unit: 'l' } as const), expectedMinor: null });

describe('basket estimate (D-236 to D-238)', () => {
  it('scales the latest price to the amount on the list', () => {
    expect(rowPrice(row(2_000), [past('2026-12-01', 5_000, 87_000), past('2026-11-01', 5_000, 50_000)])).toEqual({
      source: 'last',
      totalMinor: 34_800,
      boughtOn: '2026-12-01',
      per: { unit: 'l', priceMinor: 17_400 },
    });
    // Two lines on one day are one price.
    expect(rowPrice(row(1_000), [past('2026-12-01', 1_000, 17_000), past('2026-12-01', 3_000, 55_000)])).toMatchObject({ totalMinor: 18_000 });
  });

  it('never guesses across units, from a tick without a price, or from a price without an amount', () => {
    expect(rowPrice(row(1_000), [past('2026-12-01', 1, 9_000, 'pack'), past('2026-11-28', 1_000, null), past('2026-11-20', null, 9_000)])).toBeNull();
    expect(rowPrice(row(1_000), [])).toBeNull();
    // An older purchase in the same unit still counts.
    expect(rowPrice(row(1_000), [past('2026-12-01', 1, 9_000, 'pack'), past('2026-11-01', 1_000, 17_000)])).toMatchObject({ totalMinor: 17_000, boughtOn: '2026-11-01' });
  });

  it('takes what was paid last time when the list names no amount', () => {
    expect(rowPrice(row(null), [past('2026-12-01', 5_000, 87_000)])).toEqual({ source: 'last', totalMinor: 87_000, boughtOn: '2026-12-01', per: null });
  });

  it('prefers a receipt, then the own price', () => {
    const history = [{ ...past('2026-12-10', 1_000, 18_000), rowId: 'row' }, past('2026-12-01', 1_000, 17_000)];
    expect(rowPrice({ ...row(1_000), expectedMinor: 15_000 }, history)).toEqual({ source: 'paid', totalMinor: 18_000 });
    expect(rowPrice({ ...row(1_000), expectedMinor: 15_000 }, history.slice(1))).toEqual({ source: 'own', totalMinor: 15_000 });
  });

  it('always counts the items without a price, and rounds only the total', () => {
    const own = (totalMinor: number) => ({ source: 'own', totalMinor }) as const;
    expect(basketEstimate([own(10_049), null, own(120)])).toEqual({ aboutMinor: 10_200, priced: 2, total: 3 });
    expect(basketEstimate([own(30)])).toEqual({ aboutMinor: 30, priced: 1, total: 1 });
    expect(basketEstimate([null])).toEqual({ aboutMinor: 0, priced: 0, total: 1 });
  });
});
