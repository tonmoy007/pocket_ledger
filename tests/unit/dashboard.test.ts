import {
  balanceFigure,
  breakdown,
  comparisonRanges,
  currentPeriod,
  percentChange,
  previousPeriod,
  resolveWeekStart,
  sharePercent,
  type CategoryTotal,
} from '@/domain/dashboard/dashboard';
import { dayOfWeek, daysBetween } from '@/domain/date/local-date';
import { toWeekday } from '@/localization/device-language';

describe('calendar helpers', () => {
  it('knows the weekday and the distance between dates', () => {
    expect(dayOfWeek('2026-12-09')).toBe(3); // Wednesday
    expect(dayOfWeek('1970-01-01')).toBe(4);
    expect(dayOfWeek('1969-12-28')).toBe(0);
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2);
    expect(daysBetween('2028-03-01', '2028-02-28')).toBe(-2);
    expect(() => daysBetween('2026-02-30', '2026-03-01')).toThrow(RangeError);
  });

  it('maps the device first weekday (1 = Sunday) and falls back when unknown', () => {
    expect(toWeekday(1)).toBe(0);
    expect(toWeekday(7)).toBe(6);
    expect(toWeekday(0)).toBeNull();
    expect(toWeekday(null)).toBeNull();
    expect(resolveWeekStart('device', 6)).toBe(6);
    expect(resolveWeekStart('device', null)).toBe(0);
    expect(resolveWeekStart('monday', 6)).toBe(1);
    expect(resolveWeekStart('saturday', 1)).toBe(6);
  });
});

describe('dashboard periods', () => {
  it('starts the week on the chosen day', () => {
    // 2026-12-09 is a Wednesday.
    expect(currentPeriod('week', '2026-12-09', 0)).toEqual({ from: '2026-12-06', to: '2026-12-12' });
    expect(currentPeriod('week', '2026-12-09', 1)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(currentPeriod('week', '2026-12-09', 6)).toEqual({ from: '2026-12-05', to: '2026-12-11' });
    expect(currentPeriod('week', '2026-12-05', 6)).toEqual({ from: '2026-12-05', to: '2026-12-11' });
    expect(currentPeriod('week', '2026-12-04', 6)).toEqual({ from: '2026-11-28', to: '2026-12-04' });
    expect(currentPeriod('week', '2026-12-31', 1)).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });

  it('covers whole months, leap years included', () => {
    expect(currentPeriod('month', '2028-02-10', 0)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(previousPeriod('month', { from: '2027-01-01', to: '2027-01-31' })).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(previousPeriod('week', { from: '2026-12-06', to: '2026-12-12' })).toEqual({ from: '2026-11-29', to: '2026-12-05' });
  });

  it('compares the same days of the previous period, cut at its end', () => {
    expect(comparisonRanges('month', '2026-12-09', 0)).toEqual({
      current: { from: '2026-12-01', to: '2026-12-09' },
      previous: { from: '2026-11-01', to: '2026-11-09' },
    });
    expect(comparisonRanges('month', '2026-03-31', 0)).toEqual({
      current: { from: '2026-03-01', to: '2026-03-31' },
      previous: { from: '2026-02-01', to: '2026-02-28' },
    });
    expect(comparisonRanges('week', '2026-12-09', 6)).toEqual({
      current: { from: '2026-12-05', to: '2026-12-09' },
      previous: { from: '2026-11-28', to: '2026-12-02' },
    });
  });
});

describe('balance figure', () => {
  const totals = { incomeMinor: 5_000_000, expenseMinor: 1_234_567 };

  it('is "Net" without an opening balance and "Balance" with one', () => {
    expect(balanceFigure(null, totals)).toEqual({ kind: 'net', amountMinor: 3_765_433 });
    expect(balanceFigure({ amountMinor: 100_000, date: '2026-12-01' }, totals)).toEqual({
      kind: 'balance',
      amountMinor: 3_865_433,
      since: '2026-12-01',
    });
    expect(balanceFigure({ amountMinor: -10_000_000, date: '2026-12-01' }, totals).amountMinor).toBe(-6_234_567);
    expect(balanceFigure(null, { incomeMinor: 0, expenseMinor: 1 })).toEqual({ kind: 'net', amountMinor: -1 });
  });

  it('refuses totals outside the safe integer range', () => {
    expect(() => balanceFigure({ amountMinor: 1, date: '2026-12-01' }, { incomeMinor: Number.MAX_SAFE_INTEGER, expenseMinor: 0 })).toThrow(
      RangeError,
    );
  });
});

describe('comparison and breakdown', () => {
  it('reports a percent change only when there is something to compare with', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(100, 100)).toBe(0);
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(0, 300)).toBe(-100);
  });

  const total = (categoryId: string | null, totalMinor: number): CategoryTotal => ({
    categoryId,
    name: categoryId,
    icon: null,
    color: null,
    isDefault: true,
    totalMinor,
  });

  it('keeps the largest categories and sums the rest exactly', () => {
    const result = breakdown([total('a', 100), total('b', 300), total(null, 50), total('c', 300), total('d', 1)], 3);
    expect(result.top.map((item) => item.categoryId)).toEqual(['b', 'c', 'a']);
    expect(result.otherMinor).toBe(51);
    expect(result.totalMinor).toBe(751);
    expect(breakdown([], 5)).toEqual({ top: [], otherMinor: 0, totalMinor: 0 });
  });

  it('shows shares as whole percents', () => {
    expect(sharePercent(1, 3)).toBe(33);
    expect(sharePercent(2, 3)).toBe(67);
    expect(sharePercent(5, 0)).toBe(0);
  });
});
