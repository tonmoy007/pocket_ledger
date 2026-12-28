import type { CategoryTotal } from '@/domain/dashboard/dashboard';
import { lineKey } from '@/domain/lines/normalize';
import { spendTrendRanges } from '@/domain/report/report';
import { addSums, changeOf, groupSums, hasPast, homeShares, restSums, type PeriodSums } from '@/domain/report/spend-trend';
import { itemTrendRows, type BoughtLine } from '@/domain/shopping/item-trend';
import { changeText, trendNote } from '@/features/trends/trend-text';
import { translate } from '@/localization/i18n';

const sums = (currentMinor: number, beforeMinor: number, ...earlier: number[]): PeriodSums => ({ currentMinor, beforeMinor, bars: [...earlier, currentMinor] });

describe('the change of a row (D-290)', () => {
  it('reads as the same within 5% either way', () => {
    expect(changeOf(sums(10_500, 10_000))).toEqual({ kind: 'same' });
    expect(changeOf(sums(9_500, 10_000))).toEqual({ kind: 'same' });
    expect(changeOf(sums(10_600, 10_000))).toEqual({ kind: 'percent', up: true, percent: 6 });
  });

  it('gives a percent up to three times as much, then the difference in money', () => {
    expect(changeOf(sums(9_200, 10_000))).toEqual({ kind: 'percent', up: false, percent: 8 });
    expect(changeOf(sums(30_000, 10_000))).toEqual({ kind: 'percent', up: true, percent: 200 });
    expect(changeOf(sums(30_001, 10_000))).toEqual({ kind: 'amount', minor: 20_001 });
  });

  it('is new only when no earlier period shown has it', () => {
    expect(changeOf(sums(2_400, 0, 0, 0))).toEqual({ kind: 'new' });
    expect(changeOf(sums(2_400, 0, 0, 900))).toEqual({ kind: 'amount', minor: 2_400 });
  });

  it('says nothing about money dated later in the period', () => {
    expect(changeOf(sums(0, 0, 500))).toBeNull();
    expect(changeOf(sums(0, 500, 500))).toEqual({ kind: 'percent', up: false, percent: 100 });
  });

  it('knows whether anything lies before the period shown', () => {
    expect(hasPast([sums(5, 0, 0, 0)])).toBe(false);
    expect(hasPast([sums(5, 0, 0, 0), sums(0, 0, 3, 0)])).toBe(true);
  });
});

describe('rows and their sums', () => {
  const total = (categoryId: string, totalMinor: number): CategoryTotal => ({ categoryId, name: categoryId, icon: null, color: null, isDefault: true, totalMinor });
  const six = [6, 5, 4, 3, 2, 1].map((minor) => total(`c${minor}`, minor));

  it('keeps Home at five rows with "Other", and loses no money', () => {
    const home = homeShares({ top: six.slice(0, 5), otherMinor: 1 }, 5);
    expect(home.rows.map((row) => row.categoryId)).toEqual(['c6', 'c5', 'c4', 'c3']);
    expect(home.otherMinor).toBe(3);
    expect(homeShares({ top: six.slice(0, 5), otherMinor: 0 }, 5)).toEqual({ rows: six.slice(0, 5), otherMinor: 0 });
  });

  it('gives "Other" and a group the categories that were only used before', () => {
    const all = { food: sums(5, 4, 4), rent: sums(0, 9, 9), none: sums(1, 0, 0) };
    expect(restSums(all, ['food'], 2)).toEqual({ currentMinor: 1, beforeMinor: 9, bars: [9, 1] });
    expect(restSums(all, ['food', null], 2)).toEqual(sums(0, 9, 9));
    const groups = groupSums(all, new Map([['food', 'home'], ['rent', 'home']]), new Set(['home']), 2);
    expect(groups).toEqual({ home: { currentMinor: 5, beforeMinor: 13, bars: [13, 5] }, none: sums(1, 0, 0) });
  });

  it('adds nothing up to zeroes', () => {
    expect(addSums([], 2)).toEqual({ currentMinor: 0, beforeMinor: 0, bars: [0, 0] });
  });
});

describe('items bought (D-291)', () => {
  const eggs = { id: 'i1', name: 'Eggs', builtinKey: null, icon: null };
  const line = (boughtOn: string, name: string, totalMinor: number, extra: Partial<BoughtLine> = {}): BoughtLine => ({ name, totalMinor, receiptId: `r-${boughtOn}`, boughtOn, amount: null, item: null, ...extra });
  const range = { from: '2026-12-01', to: '2026-12-31' };
  const ranges = spendTrendRanges('month', range, '2026-12-09', 0);
  const dozen = { base: 12, unit: 'piece' } as const;

  it('joins an item under every name, with its amount, its days and its bars', () => {
    const [row] = itemTrendRows(
      [
        line('2026-10-02', 'EGG', 90, { item: eggs, amount: dozen }),
        line('2026-11-05', 'EGG', 100, { item: eggs, amount: dozen }),
        line('2026-11-20', 'EGG', 40, { item: eggs, amount: dozen }),
        line('2026-12-02', 'Brown eggs', 130, { item: eggs, amount: dozen }),
        line('2026-12-02', 'EGG', 20, { item: eggs, amount: dozen }),
      ],
      new Map(),
      range,
      ranges,
    );
    expect(row).toMatchObject({ kind: 'item', totalMinor: 150, times: 1, amount: { base: 24, unit: 'piece' } });
    expect(row?.sums).toEqual({ currentMinor: 150, beforeMinor: 100, bars: [0, 0, 0, 90, 140, 150] });
  });

  it('leaves out the amount when a line does not say how much', () => {
    const [row] = itemTrendRows([line('2026-12-02', 'EGG', 130, { item: eggs, amount: dozen }), line('2026-12-04', 'EGG', 20, { item: eggs })], new Map(), range, ranges);
    expect(row).toMatchObject({ times: 2, amount: null });
  });

  it('lists unmatched names on their own and puts what is not followed last', () => {
    const rows = itemTrendRows(
      [line('2026-12-02', 'MXD NUTS', 100), line('2026-12-05', 'Mxd Nuts', 60), line('2026-12-05', 'Carry bag', 500), line('2026-12-06', 'Soap', 200), line('2026-11-06', 'Old thing', 900)],
      new Map([[lineKey('Carry bag') ?? '', null]]),
      range,
      ranges,
    );
    expect(rows.map((row) => [row.kind, row.totalMinor])).toEqual([['printed', 200], ['printed', 160], ['other', 500]]);
    expect(rows[1]).toMatchObject({ printed: 'Mxd Nuts', receiptId: 'r-2026-12-05' });
  });

  it('has no trend for a custom range', () => {
    expect(spendTrendRanges('custom', range, '2026-12-09', 0)).toBeNull();
    expect(itemTrendRows([line('2026-12-02', 'Soap', 5)], new Map(), range, null)[0]?.sums).toBeNull();
  });
});

describe('the words of a trend', () => {
  const t: Parameters<typeof changeText>[1] = (key, params) => translate('en', key, params);
  const money = (minor: number) => `৳${minor}`;

  it('says the direction in words for a screen reader', () => {
    expect(changeText({ kind: 'percent', up: false, percent: 8 }, t, 'en', money)).toEqual({ up: false, shown: '8%', spoken: '8% less than before' });
    expect(changeText({ kind: 'amount', minor: 450 }, t, 'en', money)).toEqual({ up: true, shown: '৳450', spoken: '৳450 more than before' });
    expect(changeText({ kind: 'same' }, t, 'en', money).up).toBeNull();
  });

  it('names the days compared, or says there is nothing before', () => {
    const ranges = spendTrendRanges('month', { from: '2026-12-01', to: '2026-12-31' }, '2026-12-09', 0);
    expect(trendNote('month', ranges, true, t, 'en')).toBe('Compared with 1 Nov – 9 Nov 2026. Bars: last 6 months.');
    expect(trendNote('month', ranges, true, t, 'en', false)).toBe('Compared with 1 Nov – 9 Nov 2026.');
    expect(trendNote('month', ranges, false, t, 'en')).toBe('Nothing earlier to compare with yet.');
    expect(trendNote('custom', null, true, t, 'en')).toBeNull();
  });
});
