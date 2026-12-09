import {
  NO_FILTER,
  groupByDay,
  isFiltered,
  normalizeSearch,
  periodRange,
  toQuery,
  transactionQuerySchema,
} from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';

const item = (id: string, date: string, type: 'income' | 'expense', amountMinor: number): TransactionListItem => ({
  id,
  type,
  amountMinor,
  categoryId: null,
  categoryName: null,
  categoryIcon: null,
  categoryColor: null,
  categoryIsDefault: false,
  merchant: null,
  description: null,
  transactionDate: date,
  source: 'manual',
  receiptId: null,
  receiptItemCount: 0,
  createdAt: '2026-12-08T06:00:00.000Z',
});

describe('period presets', () => {
  it.each([
    ['all', '2026-12-08', null],
    ['last_7_days', '2026-12-08', { from: '2026-12-02', to: '2026-12-08' }],
    ['last_7_days', '2026-03-03', { from: '2026-02-25', to: '2026-03-03' }],
    ['this_month', '2026-12-08', { from: '2026-12-01', to: '2026-12-31' }],
    ['this_month', '2024-02-10', { from: '2024-02-01', to: '2024-02-29' }],
    ['last_month', '2026-12-08', { from: '2026-11-01', to: '2026-11-30' }],
    ['last_month', '2026-01-15', { from: '2025-12-01', to: '2025-12-31' }],
    ['last_month', '2026-03-31', { from: '2026-02-01', to: '2026-02-28' }],
    ['this_year', '2026-12-08', { from: '2026-01-01', to: '2026-12-31' }],
  ] as const)('%s on %s', (period, today, range) => {
    expect(periodRange(period, today)).toEqual(range);
  });
});

describe('search text', () => {
  it('trims, joins spaces and caps the length', () => {
    expect(normalizeSearch('  karim   tea ')).toBe('karim tea');
    expect(normalizeSearch('   ')).toBeNull();
    expect(normalizeSearch('x'.repeat(150))).toHaveLength(100);
    expect(normalizeSearch('করিম')).toBe('করিম');
  });
});

describe('filter to query', () => {
  it('knows when nothing is filtered', () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(isFiltered({ ...NO_FILTER, search: '   ' })).toBe(false);
    expect(isFiltered({ ...NO_FILTER, type: 'income' })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, period: 'this_month' })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, categoryId: 'cat_food' })).toBe(true);
    expect(isFiltered({ ...NO_FILTER, search: 'tea' })).toBe(true);
  });

  it('turns the choices into dates and a cleaned search', () => {
    expect(toQuery({ type: 'expense', categoryId: 'cat_food', period: 'last_month', search: ' tea  stall ' }, '2026-12-08')).toEqual({
      type: 'expense',
      categoryId: 'cat_food',
      from: '2026-11-01',
      to: '2026-11-30',
      search: 'tea stall',
    });
    expect(toQuery(NO_FILTER, '2026-12-08')).toEqual({ type: null, categoryId: null, from: null, to: null, search: null });
  });

  it('rejects a query that could not come from the screen', () => {
    const base = { type: null, categoryId: null, from: null, to: null, search: null };
    expect(transactionQuerySchema.safeParse({ ...base, from: '2026-12-08', to: '2026-12-01' }).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ ...base, from: '2026-02-30' }).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ ...base, search: '' }).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ ...base, type: 'transfer' }).success).toBe(false);
    expect(transactionQuerySchema.safeParse({ ...base, sql: '1=1' }).success).toBe(false);
  });
});

describe('days in the list', () => {
  it('groups consecutive rows by date and totals each day in poisha', () => {
    const sections = groupByDay([
      item('a', '2026-12-08', 'expense', 25_050),
      item('b', '2026-12-08', 'income', 5_000_000),
      item('c', '2026-12-08', 'expense', 1),
      item('d', '2026-12-06', 'expense', 99_999_999_999),
    ]);
    expect(sections.map((section) => [section.date, section.data.length, section.expenseMinor, section.incomeMinor])).toEqual([
      ['2026-12-08', 3, 25_051, 5_000_000],
      ['2026-12-06', 1, 99_999_999_999, 0],
    ]);
    expect(groupByDay([])).toEqual([]);
  });
});
