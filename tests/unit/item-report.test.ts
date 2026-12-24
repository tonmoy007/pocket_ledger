import type { ItemAmount } from '@/domain/shopping/amount';
import { explainedSpending, itemReport, itemReportRange, unitPriceMinor, type ReportPurchase } from '@/domain/shopping/item-report';

const litres = (n: number): ItemAmount => ({ base: n * 1000, unit: 'l' });
const bought = (boughtOn: string, amount: ItemAmount | null, paidMinor: number | null, merchant: string | null = 'Shop A'): ReportPurchase => ({
  boughtOn,
  amount,
  paidMinor,
  merchant,
  merchantKey: merchant?.toLowerCase() ?? null,
});

describe('item report (D-232 to D-235)', () => {
  it('covers the last three months or this year, up to today', () => {
    expect(itemReportRange('months3', '2026-12-24')).toEqual({ from: '2026-09-25', to: '2026-12-24' });
    expect(itemReportRange('months3', '2026-02-10')).toEqual({ from: '2025-11-11', to: '2026-02-10' });
    expect(itemReportRange('months3', '2026-05-31')).toEqual({ from: '2026-03-01', to: '2026-05-31' });
    expect(itemReportRange('months3', '2028-05-31')).toEqual({ from: '2028-03-01', to: '2028-05-31' });
    expect(itemReportRange('year', '2026-12-24')).toEqual({ from: '2026-01-01', to: '2026-12-24' });
  });

  it('adds up what was paid and how much was bought, and says what it does not know', () => {
    const report = itemReport([
      bought('2026-12-20', litres(5), 87_000),
      bought('2026-11-20', litres(5), 86_000),
      bought('2026-10-20', litres(5), null),
      bought('2026-10-01', litres(5), 82_500),
    ]);
    expect(report).toMatchObject({ spentMinor: 255_500, times: 4, pricedTimes: 3, measuredTimes: 4, amounts: [{ base: 20_000, unit: 'l' }] });
    expect(report.prices).toMatchObject({ unit: 'l', changeMinor: 900, rough: false, days: [{ date: '2026-10-01', priceMinor: 16_500 }, { priceMinor: 17_200 }, { priceMinor: 17_400 }] });
  });

  it('never shows a trend with fewer than three priced days in the same unit', () => {
    // Three lines on one receipt are one price.
    const oneDay = itemReport([bought('2026-12-20', litres(1), 17_000), bought('2026-12-20', litres(2), 35_000), bought('2026-12-20', litres(1), 18_000)]);
    expect(oneDay.prices).toMatchObject({ changeMinor: null, days: [{ priceMinor: 17_500 }] });
    expect(oneDay.times).toBe(1);
    const mixed = itemReport([
      bought('2026-12-01', { base: 500, unit: 'g' }, 5_000),
      bought('2026-12-05', { base: 1, unit: 'pack' }, 9_000),
      bought('2026-12-09', { base: 1000, unit: 'kg' }, 11_000),
    ]);
    expect(mixed.prices).toMatchObject({ unit: 'kg', changeMinor: null, days: [{ priceMinor: 10_000 }, { priceMinor: 11_000 }] });
    expect(mixed.amounts).toEqual([{ base: 1500, unit: 'kg' }, { base: 1, unit: 'pack' }]);
    expect(itemReport([bought('2026-12-01', null, 5_000)]).prices).toBeNull();
    expect(itemReport([bought('2026-12-01', litres(1), null)]).prices).toBeNull();
  });

  it('averages each shop over what was paid there, not over its prices', () => {
    const report = itemReport([
      bought('2026-12-01', litres(1), 20_000, 'Shop B'),
      bought('2026-12-05', litres(5), 85_000),
      bought('2026-12-09', litres(1), 19_000),
      bought('2026-12-12', litres(1), 18_000, null),
    ]);
    expect(report.prices?.shops).toEqual([
      { merchant: 'Shop A', priceMinor: 17_333, times: 2 },
      { merchant: null, priceMinor: 18_000, times: 1 },
      { merchant: 'Shop B', priceMinor: 20_000, times: 1 },
    ]);
  });

  it('counts eggs the way they were bought last, and calls pack prices rough', () => {
    const eggs = itemReport([bought('2026-12-01', { base: 12, unit: 'dozen' }, 14_400), bought('2026-12-09', { base: 5, unit: 'piece' }, 6_500)]);
    expect(eggs.amounts).toEqual([{ base: 17, unit: 'piece' }]);
    expect(eggs.prices).toMatchObject({ unit: 'piece', days: [{ priceMinor: 1_200 }, { priceMinor: 1_300 }] });
    expect(itemReport([bought('2026-12-01', { base: 2, unit: 'pack' }, 9_000)]).prices).toMatchObject({ unit: 'pack', rough: true });
  });

  it('rounds a unit price half up with whole numbers only', () => {
    expect(unitPriceMinor(9_860, 1_160, 'kg')).toBe(8_500);
    expect(unitPriceMinor(1, 2, 'piece')).toBe(1);
    expect(unitPriceMinor(99_999_999_999, 1, 'kg')).toBe(99_999_999_999_000);
  });

  it('never explains more of an entry than was paid, nor a receipt twice', () => {
    expect(explainedSpending([{ amountMinor: 1_240_000, receiptIds: ['a'] }, { amountMinor: 50_000, receiptIds: [] }], new Map([['a', 1_248_648]]))).toEqual({ explainedMinor: 1_240_000, totalMinor: 1_290_000 });
    expect(explainedSpending([{ amountMinor: 600, receiptIds: ['a'] }, { amountMinor: 400, receiptIds: ['a', 'b'] }], new Map([['a', 700], ['b', 100]]))).toEqual({ explainedMinor: 800, totalMinor: 1_000 });
    expect(explainedSpending([], new Map([['a', 700]]))).toEqual({ explainedMinor: 0, totalMinor: 0 });
  });
});
