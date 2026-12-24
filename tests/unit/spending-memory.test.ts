import { addDays, type LocalDate } from '@/domain/date/local-date';
import {
  categoryChanges,
  computeMemory,
  computePatterns,
  homeInsight,
  insightKey,
  madInt,
  unusualExpenses,
  weekWindows,
  weeklySpending,
  type CategoryFacts,
  type ExpenseRow,
  type MemoryInput,
} from '@/domain/insights/spending-memory';
import { parseWorking, workingForInsight, workingParam } from '@/domain/insights/working';

// Wednesday 9 December 2026; weeks start on Sunday (0), so this week is 6 to 9 December.
const TODAY = '2026-12-09' as LocalDate;

const categories = new Map<string, CategoryFacts>([
  ['cat_food', { id: 'cat_food', groupId: 'grp_food', spendClass: 'neutral' }],
  ['cat_shopping', { id: 'cat_shopping', groupId: 'grp_lifestyle', spendClass: 'neutral' }],
  ['cat_healthcare', { id: 'cat_healthcare', groupId: 'grp_health', spendClass: 'essential' }],
]);

let counter = 0;
function row(date: string, amountMinor: number, categoryId: string | null = 'cat_food', merchant: string | null = null): ExpenseRow {
  counter += 1;
  return { id: `t${String(counter).padStart(4, '0')}`, date: date as LocalDate, amountMinor, categoryId, merchantKey: merchant?.toLowerCase() ?? null, merchant };
}

function input(expenses: ExpenseRow[], overrides: Partial<MemoryInput> = {}): MemoryInput {
  const first = expenses.reduce<LocalDate | null>((min, e) => (min === null || e.date < min ? e.date : min), null);
  return { currency: 'BDT', today: TODAY, weekStart: 0, expenses, firstExpenseDate: first, categories, ...overrides };
}

/** The same weekday-of-week pattern for `weeks` earlier weeks: one ৳100 food entry each Monday. */
function steadyWeeks(weeks: number, amountMinor = 10_000, categoryId = 'cat_food'): ExpenseRow[] {
  const rows: ExpenseRow[] = [];
  for (let back = 1; back <= weeks; back += 1) rows.push(row(addDays('2026-12-07' as LocalDate, -7 * back), amountMinor, categoryId));
  // Start history on the earliest Sunday so each of those weeks counts.
  rows.push(row(addDays('2026-12-06' as LocalDate, -7 * weeks), 1, categoryId));
  return rows;
}

describe('Spending Memory', () => {
  beforeEach(() => {
    counter = 0;
  });

  it('says not enough data below 14 days or 10 entries', () => {
    const few = Array.from({ length: 9 }, (_, i) => row(addDays(TODAY, -20 - i), 1_000));
    expect(computePatterns(input(few)).status).toBe('not_enough_data');
    const recent = Array.from({ length: 12 }, (_, i) => row(addDays(TODAY, -(i % 5)), 1_000));
    expect(computePatterns(input(recent)).status).toBe('not_enough_data');
  });

  it('finds averages, top categories, busiest weekday and repeat merchants', () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, i) => row(addDays('2026-11-02' as LocalDate, 7 * (i % 5)), 20_000, 'cat_food', 'Agora')),
      row('2026-11-20', 50_000, 'cat_shopping', 'Aarong'),
      row('2026-11-21', 1_000, 'cat_shopping'),
    ];
    const patterns = computePatterns(input(rows));
    expect(patterns.status).toBe('ready');
    expect(patterns.entryCount).toBe(12);
    expect(patterns.range).toEqual({ from: '2026-11-02', to: TODAY });
    // 251,000 over 38 days.
    expect(patterns.averagePerDayMinor).toBe(Math.floor(251_000 / 38));
    expect(patterns.topCategories[0]).toEqual({ categoryId: 'cat_food', count: 10, totalMinor: 200_000 });
    expect(patterns.busiestWeekday).toBe(1);
    expect(patterns.topMerchants).toEqual([{ merchantKey: 'agora', name: 'Agora', count: 10, totalMinor: 200_000 }]);
  });

  it('builds week windows only for weeks with full history', () => {
    const windows = weekWindows(TODAY, 0, '2026-11-15' as LocalDate);
    expect(windows.current).toEqual({ from: '2026-12-06', to: TODAY });
    expect(windows.earlier).toEqual([
      { from: '2026-11-29', to: '2026-12-02' },
      { from: '2026-11-22', to: '2026-11-25' },
      { from: '2026-11-15', to: '2026-11-18' },
    ]);
    expect(weekWindows(TODAY, 0, null).earlier).toEqual([]);
  });

  it('needs four earlier weeks for the weekly summary', () => {
    expect(weeklySpending(input(steadyWeeks(3)))).toBeNull();
    const steady = weeklySpending(input([...steadyWeeks(5), row('2026-12-07', 10_000)]));
    expect(steady).toMatchObject({ type: 'weekly_spending', direction: 'steady', currentMinor: 10_000 });
  });

  it('calls a week up only past 20% and ৳200', () => {
    const smallRise = weeklySpending(input([...steadyWeeks(5), row('2026-12-07', 15_000)]));
    expect(smallRise).toMatchObject({ direction: 'steady' });
    const bigRise = weeklySpending(input([...steadyWeeks(5), row('2026-12-07', 40_000)]));
    expect(bigRise).toMatchObject({ direction: 'up', currentMinor: 40_000, changePercent: 300 });
    const drop = weeklySpending(input([...steadyWeeks(5, 50_000)]));
    expect(drop).toMatchObject({ direction: 'down', currentMinor: 0 });
  });

  it('flags a non-essential category rise and never an essential one', () => {
    const rows = [...steadyWeeks(5, 40_000, 'cat_shopping'), ...steadyWeeks(5, 40_000, 'cat_healthcare'), row('2026-12-07', 90_000, 'cat_shopping'), row('2026-12-07', 90_000, 'cat_healthcare')];
    const changes = categoryChanges(input(rows));
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ type: 'category_up', categoryId: 'cat_shopping', currentMinor: 90_000, baselineMinor: 40_000 });
  });

  it('ignores a rise from a small usual', () => {
    const rows = [...steadyWeeks(5, 10_000, 'cat_shopping'), row('2026-12-07', 90_000, 'cat_shopping')];
    expect(categoryChanges(input(rows))).toEqual([]);
  });

  it('computes the median absolute deviation in integers', () => {
    expect(madInt([10, 20, 30, 40, 1_000])).toBe(10);
  });

  it('flags an entry far above its category usual, against at least 8 entries', () => {
    const history = Array.from({ length: 8 }, (_, i) => row(addDays('2026-11-01' as LocalDate, i * 3), 20_000 + i * 100));
    const big = row('2026-12-08', 200_000);
    const found = unusualExpenses(input([...history, big]));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ type: 'unusual_expense', transactionId: big.id, amountMinor: 200_000 });
    expect(unusualExpenses(input([...history.slice(1), big]))).toEqual([]);
    expect(unusualExpenses(input([...history, row('2026-12-08', 45_000)]))).toEqual([]);
  });

  it('never flags an essential entry as unusual', () => {
    const history = Array.from({ length: 8 }, (_, i) => row(addDays('2026-11-01' as LocalDate, i * 3), 20_000, 'cat_healthcare'));
    expect(unusualExpenses(input([...history, row('2026-12-08', 500_000, 'cat_healthcare')]))).toEqual([]);
  });

  it('picks one Home insight: unusual first, skipping put-away keys', () => {
    const history = Array.from({ length: 8 }, (_, i) => row(addDays('2026-11-01' as LocalDate, i * 3), 20_000));
    const rows = [...steadyWeeks(5, 40_000, 'cat_shopping'), row('2026-12-07', 90_000, 'cat_shopping'), ...history, row('2026-12-08', 200_000)];
    const memory = computeMemory(input(rows));
    const first = homeInsight(memory.insights, new Set());
    expect(first?.type).toBe('unusual_expense');
    const next = homeInsight(memory.insights, new Set(first === null ? [] : [insightKey(first)]));
    expect(next?.type).toBe('category_up');
  });

  it('traces each insight to its entries, round-tripping the route parameter', () => {
    const rows = [...steadyWeeks(5), row('2026-12-07', 40_000)];
    const weekly = weeklySpending(input(rows));
    expect(weekly).not.toBeNull();
    if (weekly === null) return;
    const working = workingForInsight(weekly);
    expect(working).toEqual({ type: 'expense', from: '2026-12-06', to: TODAY, categoryIds: null, merchantKey: null, transactionIds: null });
    expect(parseWorking(workingParam(working))).toEqual(working);
  });

  it('rejects a working that is not valid', () => {
    expect(parseWorking(undefined)).toBeNull();
    expect(parseWorking('not json')).toBeNull();
    expect(parseWorking(JSON.stringify({ type: 'expense', from: '2026-12-09', to: '2026-12-01', categoryIds: null, merchantKey: null, transactionIds: null }))).toBeNull();
    expect(parseWorking(JSON.stringify({ type: 'expense', from: '2026-12-01', to: '2026-12-09', categoryIds: null, merchantKey: null, transactionIds: null, sql: 'x' }))).toBeNull();
  });
});
