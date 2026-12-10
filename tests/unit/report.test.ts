import {
  averagePerDay,
  buckets,
  canGoForward,
  daysCounted,
  reportComparison,
  reportRange,
  shiftRange,
  totalsFor,
  trendRanges,
  TREND_LENGTH,
} from '@/domain/report/report';

describe('report periods', () => {
  it('finds the week, month and year around a date', () => {
    // Wednesday 9 December 2026; weeks starting Saturday (6).
    expect(reportRange('week', '2026-12-09', 6)).toEqual({ from: '2026-12-05', to: '2026-12-11' });
    expect(reportRange('week', '2026-12-09', 1)).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(reportRange('month', '2026-12-09', 0)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(reportRange('month', '2028-02-10', 0)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(reportRange('year', '2026-12-09', 0)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('steps whole periods across month and year ends', () => {
    const december = reportRange('month', '2026-12-09', 0);
    expect(shiftRange('month', december, 1, 0)).toEqual({ from: '2027-01-01', to: '2027-01-31' });
    expect(shiftRange('month', december, -10, 0)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(shiftRange('month', december, -12, 0)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    const week = reportRange('week', '2026-12-30', 6);
    expect(shiftRange('week', week, 1, 6)).toEqual({ from: '2027-01-02', to: '2027-01-08' });
    expect(shiftRange('year', reportRange('year', '2026-06-01', 0), -1, 0)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(() => shiftRange('month', december, 0.5, 0)).toThrow(RangeError);
  });

  it('stops stepping forward at the period that holds today', () => {
    expect(canGoForward(reportRange('month', '2026-12-09', 0), '2026-12-09')).toBe(false);
    expect(canGoForward(reportRange('month', '2026-11-09', 0), '2026-12-09')).toBe(true);
    expect(canGoForward(reportRange('week', '2026-12-04', 6), '2026-12-05')).toBe(true);
  });
});

describe('report comparison', () => {
  it('compares a running month with the same days of the one before', () => {
    expect(reportComparison('month', reportRange('month', '2027-03-31', 0), '2027-03-31', 0)).toEqual({
      current: { from: '2027-03-01', to: '2027-03-31' },
      previous: { from: '2027-02-01', to: '2027-02-28' },
      partial: true,
    });
    expect(reportComparison('month', reportRange('month', '2026-12-09', 0), '2026-12-09', 0)).toEqual({
      current: { from: '2026-12-01', to: '2026-12-09' },
      previous: { from: '2026-11-01', to: '2026-11-09' },
      partial: true,
    });
  });

  it('compares a finished period with the whole one before', () => {
    expect(reportComparison('month', reportRange('month', '2026-11-15', 0), '2026-12-09', 0)).toEqual({
      current: { from: '2026-11-01', to: '2026-11-30' },
      previous: { from: '2026-10-01', to: '2026-10-31' },
      partial: false,
    });
  });

  it('cuts a leap-year comparison at the end of the shorter year', () => {
    const comparison = reportComparison('year', reportRange('year', '2028-12-31', 0), '2028-12-31', 0);
    expect(comparison.previous).toEqual({ from: '2027-01-01', to: '2027-12-31' });
  });
});

describe('daily average', () => {
  it('divides by the days so far in a running period and by every day of a past one', () => {
    expect(daysCounted({ from: '2026-12-01', to: '2026-12-31' }, '2026-12-09')).toBe(9);
    expect(daysCounted({ from: '2026-11-01', to: '2026-11-30' }, '2026-12-09')).toBe(30);
    expect(daysCounted({ from: '2027-01-01', to: '2027-01-31' }, '2026-12-09')).toBe(0);
  });

  it('rounds half up in whole poisha with integer arithmetic', () => {
    expect(averagePerDay(1000, 3)).toBe(333);
    expect(averagePerDay(1001, 2)).toBe(501);
    expect(averagePerDay(999, 2)).toBe(500);
    expect(averagePerDay(0, 7)).toBe(0);
    expect(averagePerDay(500, 0)).toBe(0);
    expect(averagePerDay(9_007_199_254_740, 31)).toBe(290_554_814_669);
    expect(() => averagePerDay(-1, 3)).toThrow(RangeError);
    expect(() => averagePerDay(1.5, 3)).toThrow(RangeError);
  });
});

describe('report buckets', () => {
  it('gives every day of a week a bar, zero when nothing was recorded', () => {
    const week = reportRange('week', '2026-12-09', 6);
    const result = buckets('week', week, [
      { key: '2026-12-06', incomeMinor: 0, expenseMinor: 500 },
      { key: '2026-12-09', incomeMinor: 10_000, expenseMinor: 250 },
    ]);
    expect(result).toHaveLength(7);
    expect(result[0]).toEqual({ range: { from: '2026-12-05', to: '2026-12-05' }, incomeMinor: 0, expenseMinor: 0 });
    expect(result[1]?.expenseMinor).toBe(500);
    expect(result[4]).toEqual({ range: { from: '2026-12-09', to: '2026-12-09' }, incomeMinor: 10_000, expenseMinor: 250 });
  });

  it('gives a month one bar per day, including 29 February', () => {
    expect(buckets('month', reportRange('month', '2028-02-03', 0), [])).toHaveLength(29);
  });

  it('gives a year one bar per month', () => {
    const result = buckets('year', reportRange('year', '2026-05-01', 0), [{ key: '2026-02', incomeMinor: 1, expenseMinor: 2 }]);
    expect(result).toHaveLength(12);
    expect(result[1]).toEqual({ range: { from: '2026-02-01', to: '2026-02-28' }, incomeMinor: 1, expenseMinor: 2 });
    expect(result[11]?.range).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});

describe('report trend', () => {
  it('lists the last periods oldest first, ending with the selected one', () => {
    const month = reportRange('month', '2026-02-10', 0);
    const ranges = trendRanges('month', month, 0);
    expect(ranges).toHaveLength(TREND_LENGTH.month);
    expect(ranges[0]).toEqual({ from: '2025-09-01', to: '2025-09-30' });
    expect(ranges[ranges.length - 1]).toEqual(month);
  });

  it('adds daily and monthly rows into the ranges they fall in', () => {
    const ranges = [
      { from: '2026-11-01', to: '2026-11-30' },
      { from: '2026-12-01', to: '2026-12-31' },
    ];
    expect(
      totalsFor(ranges, [
        { key: '2026-10-31', incomeMinor: 9, expenseMinor: 9 },
        { key: '2026-11-30', incomeMinor: 100, expenseMinor: 5 },
        { key: '2026-12-01', incomeMinor: 0, expenseMinor: 7 },
        { key: '2026-12-31', incomeMinor: 1, expenseMinor: 1 },
      ]),
    ).toEqual([
      { range: ranges[0], incomeMinor: 100, expenseMinor: 5 },
      { range: ranges[1], incomeMinor: 1, expenseMinor: 8 },
    ]);
    const years = [
      { from: '2025-01-01', to: '2025-12-31' },
      { from: '2026-01-01', to: '2026-12-31' },
    ];
    expect(totalsFor(years, [{ key: '2025-12', incomeMinor: 3, expenseMinor: 4 }])).toEqual([
      { range: years[0], incomeMinor: 3, expenseMinor: 4 },
      { range: years[1], incomeMinor: 0, expenseMinor: 0 },
    ]);
  });

  it('refuses totals outside the safe integer range', () => {
    const big = Number.MAX_SAFE_INTEGER;
    expect(() =>
      totalsFor([{ from: '2026-12-01', to: '2026-12-31' }], [
        { key: '2026-12-01', incomeMinor: big, expenseMinor: 0 },
        { key: '2026-12-02', incomeMinor: big, expenseMinor: 0 },
      ]),
    ).toThrow(RangeError);
  });
});
