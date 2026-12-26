import {
  averagePerDay,
  bucketUnit,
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
import { monthChoices, YEARS_PER_PAGE, yearChoices, yearPageStart } from '@/domain/report/period-choice';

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

describe('a custom range', () => {
  const range = { from: '2026-11-20', to: '2026-12-03' };

  it('moves by its own number of days', () => {
    expect(shiftRange('custom', range, -1, 0)).toEqual({ from: '2026-11-06', to: '2026-11-19' });
    expect(shiftRange('custom', range, 1, 0)).toEqual({ from: '2026-12-04', to: '2026-12-17' });
    expect(shiftRange('custom', { from: '2026-12-09', to: '2026-12-09' }, -1, 0)).toEqual({ from: '2026-12-08', to: '2026-12-08' });
  });

  it('is compared with the same number of days before, up to today while it runs', () => {
    expect(reportComparison('custom', range, '2026-12-09', 0)).toEqual({
      current: range,
      previous: { from: '2026-11-06', to: '2026-11-19' },
      partial: false,
    });
    expect(reportComparison('custom', range, '2026-11-22', 0)).toEqual({
      current: { from: '2026-11-20', to: '2026-11-22' },
      previous: { from: '2026-11-06', to: '2026-11-08' },
      partial: true,
    });
  });

  it('has no trend', () => {
    expect(trendRanges('custom', range, 0)).toEqual([]);
  });

  it('draws days up to a month, then months up to two years, then years', () => {
    expect(bucketUnit('custom', { from: '2026-12-01', to: '2026-12-31' })).toBe('day');
    expect(bucketUnit('custom', { from: '2026-12-01', to: '2027-01-01' })).toBe('month');
    expect(bucketUnit('custom', { from: '2025-01-15', to: '2026-12-31' })).toBe('month');
    expect(bucketUnit('custom', { from: '2024-12-31', to: '2026-12-31' })).toBe('year');
  });

  it('gives every day across a month end a bar', () => {
    const result = buckets('custom', range, [{ key: '2026-12-01', incomeMinor: 5, expenseMinor: 7 }]);
    expect(result).toHaveLength(14);
    expect(result[11]).toEqual({ range: { from: '2026-12-01', to: '2026-12-01' }, incomeMinor: 5, expenseMinor: 7 });
  });

  it('cuts the first and last month to the range, across a year end', () => {
    const rows = [
      { key: '2026-11', incomeMinor: 1, expenseMinor: 2 },
      { key: '2027-01', incomeMinor: 3, expenseMinor: 4 },
    ];
    expect(buckets('custom', { from: '2026-11-20', to: '2027-01-05' }, rows)).toEqual([
      { range: { from: '2026-11-20', to: '2026-11-30' }, incomeMinor: 1, expenseMinor: 2 },
      { range: { from: '2026-12-01', to: '2026-12-31' }, incomeMinor: 0, expenseMinor: 0 },
      { range: { from: '2027-01-01', to: '2027-01-05' }, incomeMinor: 3, expenseMinor: 4 },
    ]);
  });

  it('adds the months of each year in a long range', () => {
    const rows = [
      { key: '2024-06', incomeMinor: 1, expenseMinor: 10 },
      { key: '2025-01', incomeMinor: 2, expenseMinor: 20 },
      { key: '2025-12', incomeMinor: 4, expenseMinor: 40 },
    ];
    expect(buckets('custom', { from: '2024-06-15', to: '2026-12-09' }, rows)).toEqual([
      { range: { from: '2024-06-15', to: '2024-12-31' }, incomeMinor: 1, expenseMinor: 10 },
      { range: { from: '2025-01-01', to: '2025-12-31' }, incomeMinor: 6, expenseMinor: 60 },
      { range: { from: '2026-01-01', to: '2026-12-09' }, incomeMinor: 0, expenseMinor: 0 },
    ]);
  });
});

describe('period choices', () => {
  it('offers twelve months, the ones after today switched off', () => {
    const months = monthChoices(2026, '2026-10-09');
    expect(months).toHaveLength(12);
    expect(months[9]).toEqual({ from: '2026-10-01', enabled: true });
    expect(months[10]).toEqual({ from: '2026-11-01', enabled: false });
  });

  it('pages years so that this year is last on the newest page', () => {
    expect(yearPageStart(2026, 2026)).toBe(2015);
    expect(yearPageStart(2015, 2026)).toBe(2015);
    expect(yearPageStart(2014, 2026)).toBe(2003);
    expect(yearPageStart(2030, 2026)).toBe(2015);
    const years = yearChoices(2015, '2026-10-09');
    expect(years).toHaveLength(YEARS_PER_PAGE);
    expect(years[11]).toEqual({ from: '2026-01-01', enabled: true });
  });
});
