import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPORT_PERIODS, type Bucket, type ReportSnapshot } from '@/domain/report/report';
import { bucketLabel, trendLabel } from '@/features/reports/period-text';
import { SHARES_SHOWN, visibleShares } from '@/features/reports/visible-shares';
import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

const read = (file: string) => readFileSync(join(__dirname, '../../src/features', file), 'utf8');

describe('category rows on Reports (D-287)', () => {
  const rows = (count: number) => Array.from({ length: count }, (_, index) => index);

  it('shows the five largest and counts the rest', () => {
    expect(visibleShares(rows(10), false)).toEqual({ shown: [0, 1, 2, 3, 4], hidden: 5, folds: true });
    expect(visibleShares(rows(10), true)).toEqual({ shown: rows(10), hidden: 0, folds: true });
  });

  it('never folds away a single row, and folds nothing in a short list', () => {
    expect(visibleShares(rows(SHARES_SHOWN + 1), false)).toEqual({ shown: rows(6), hidden: 0, folds: false });
    expect(visibleShares([], false)).toEqual({ shown: [], hidden: 0, folds: false });
  });
});

describe('labels under the bars', () => {
  const day = (date: string): Bucket => ({ range: { from: date, to: date }, incomeMinor: 0, expenseMinor: 0 });
  const month = { period: 'month', unit: 'day', buckets: Array.from({ length: 31 }) } as unknown as ReportSnapshot;

  it('names the 1st and every 5th day of a month', () => {
    const named = Array.from({ length: 31 }, (_, index) => bucketLabel(day(`2026-12-${String(index + 1).padStart(2, '0')}`), month, 'en')).filter((label) => label !== '');
    expect(named).toEqual(['1', '5', '10', '15', '20', '25', '30']);
  });

  it('uses the language of the app', () => {
    expect(trendLabel({ from: '2026-01-01', to: '2026-12-31' }, 'year', 'bn')).toBe('২০২৬');
  });
});

describe('Reports layout (D-284 to D-288)', () => {
  const screen = read('reports/reports-screen.tsx');

  it('puts the figures first, then Ask, the chart, the categories, the largest, the insights and the export', () => {
    const order = ['<SummaryCard', '<AskBox', '<TimeCard', '<CategoriesCard', 'testID="reports-largest"', '<InsightsSection', '<ExportCard'].map((part) => screen.indexOf(part));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('keeps no second chart: one card switches between the period and the last few', () => {
    expect(screen.match(/<TimeCard/g)).toHaveLength(1);
    const card = read('reports/time-card.tsx');
    expect(card).toContain("{period !== 'custom' ? (");
    for (const period of REPORT_PERIODS) {
      expect(en[`reports.tapTrend.${period}`].length).toBeGreaterThan(0);
      expect(bn[`reports.tapTrend.${period}`].length).toBeGreaterThan(0);
    }
  });

  it('folds Ask to one line until it is tapped', () => {
    const ask = read('insights/ask-box.tsx');
    expect(ask).toContain('{open ? (');
    expect(ask).toContain('setOpen(true)');
  });
});
