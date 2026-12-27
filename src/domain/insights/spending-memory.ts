import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { addDays, daysBetween, dayOfWeek, type LocalDate } from '@/domain/date/local-date';
import { percentChange, type Weekday } from '@/domain/dashboard/dashboard';
import type { SpendClass } from '@/domain/category/default-categories';
import { medianInt } from '@/domain/recurring/stats';
import type { DateRange } from '@/domain/transaction/transaction-query';

/**
 * Spending Memory, method version 1 (SRS §9.3 A, B, E). Pure functions over confirmed, live expense
 * entries; Pocket Check reconcile entries are left out before they reach here (SRS §23.5.2). Every
 * figure is an integer number of poisha. An insight carries its evidence (the method, the dates and
 * how many entries it read) instead of a confidence score, and is not produced below its minimum
 * history. Essentials are never questioned (SRS §23.2): they appear in plain patterns only.
 */
export const SPENDING_MEMORY_METHOD = 'spending_memory_v1';

/** One confirmed, live expense entry, as Spending Memory reads it. */
export interface ExpenseRow {
  readonly id: string;
  readonly date: LocalDate;
  readonly amountMinor: number;
  readonly categoryId: string | null;
  readonly merchantKey: string | null;
  readonly merchant: string | null;
  /** What its receipt items count under each category (D-270), adding up to the amount; absent when it counts whole. */
  readonly parts?: readonly CategoryPart[];
}

export interface CategoryPart {
  readonly categoryId: string;
  readonly amountMinor: number;
}

/** One row per entry and category, for every figure about a category. Figures about entries or shops read the entries. */
export function categoryRows(expenses: readonly ExpenseRow[]): ExpenseRow[] {
  return expenses.flatMap((row) => (row.parts === undefined ? [row] : row.parts.map((part) => ({ ...row, ...part, parts: undefined }))));
}

export interface CategoryFacts {
  readonly id: string;
  readonly groupId: string | null;
  readonly spendClass: SpendClass;
}

/** How far back Spending Memory reads. Enough for 8 weeks of baseline, 90 days of anomalies and three earlier months for the ideas. */
export const MEMORY_LOOKBACK_DAYS = 125;
/** Patterns need at least this many days since the first entry, and this many entries. */
export const PATTERN_MIN_DAYS = 14;
export const PATTERN_MIN_ENTRIES = 10;
/** Weekly comparisons need this many earlier weeks of history, and read at most `BASELINE_WEEKS`. */
export const WEEKLY_MIN_WEEKS = 4;
export const BASELINE_WEEKS = 8;
/** "Up" or "down" from 20% and ৳200 away from the usual. */
export const WEEKLY_CHANGE_PERCENT = 20;
export const WEEKLY_CHANGE_MIN_MINOR = 20_000;
/** A category is "up" from 30% and ৳300 above its usual, from a usual of at least ৳300. */
export const CATEGORY_CHANGE_PERCENT = 30;
export const CATEGORY_CHANGE_MIN_MINOR = 30_000;
export const CATEGORY_BASELINE_MIN_MINOR = 30_000;
/** An entry of the last 7 days is unusual against at least 8 entries of the 90 days before. */
export const ANOMALY_RECENT_DAYS = 7;
export const ANOMALY_BASELINE_DAYS = 90;
export const ANOMALY_MIN_ENTRIES = 8;
export const ANOMALY_MIN_MINOR = 50_000;
export const TOP_LIST_SIZE = 3;

export interface Evidence {
  readonly method: typeof SPENDING_MEMORY_METHOD;
  /** The entries the figure was read from. */
  readonly range: DateRange;
  readonly entryCount: number;
  readonly weeksOfHistory?: number;
}

export type Insight =
  | {
      readonly type: 'weekly_spending';
      readonly direction: 'up' | 'down' | 'steady';
      /** This week so far. */
      readonly currentMinor: number;
      /** The average of the same days of the earlier weeks. */
      readonly baselineMinor: number;
      readonly changePercent: number | null;
      readonly week: DateRange;
      readonly evidence: Evidence;
    }
  | {
      readonly type: 'category_up';
      readonly categoryId: string;
      readonly currentMinor: number;
      readonly baselineMinor: number;
      readonly changePercent: number;
      readonly week: DateRange;
      readonly evidence: Evidence;
    }
  | {
      readonly type: 'unusual_expense';
      readonly transactionId: string;
      readonly categoryId: string;
      readonly date: LocalDate;
      readonly amountMinor: number;
      /** The usual entry in that category. */
      readonly medianMinor: number;
      readonly evidence: Evidence;
    };

export type InsightType = Insight['type'];

export interface Patterns {
  readonly status: 'ready' | 'not_enough_data';
  readonly range: DateRange;
  readonly entryCount: number;
  readonly averagePerDayMinor: number;
  readonly averagePerWeekMinor: number;
  readonly averagePerMonthMinor: number;
  /** By number of entries. */
  readonly topCategories: readonly { readonly categoryId: string; readonly count: number; readonly totalMinor: number }[];
  /** The weekday with the most expense entries, 0 = Sunday; null when two or more tie. */
  readonly busiestWeekday: number | null;
  readonly topMerchants: readonly { readonly merchantKey: string; readonly name: string; readonly count: number; readonly totalMinor: number }[];
}

export interface MemoryInput {
  /** The ledger's currency; the ৳ thresholds above are scaled to it (D-206). */
  readonly currency: CurrencyCode;
  readonly today: LocalDate;
  readonly weekStart: Weekday;
  /** Expenses dated within `MEMORY_LOOKBACK_DAYS` up to today. */
  readonly expenses: readonly ExpenseRow[];
  /** The date of the user's first expense ever, for minimum history; null with none. */
  readonly firstExpenseDate: LocalDate | null;
  readonly categories: ReadonlyMap<string, CategoryFacts>;
}

export interface MemorySnapshot {
  readonly method: typeof SPENDING_MEMORY_METHOD;
  readonly today: LocalDate;
  readonly patterns: Patterns;
  /** Weekly summary first, then category changes, then unusual entries. */
  readonly insights: readonly Insight[];
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  if (!Number.isSafeInteger(total)) throw new RangeError('Total is outside the safe integer range');
  return total;
}

export function weekStartOf(date: LocalDate, weekStart: Weekday): LocalDate {
  return addDays(date, -((dayOfWeek(date) - weekStart + 7) % 7));
}

function isEssential(categories: ReadonlyMap<string, CategoryFacts>, id: string | null): boolean {
  return id !== null && categories.get(id)?.spendClass === 'essential';
}

/** Days of history before `today`, counted from the first expense. */
function historyDays(first: LocalDate | null, today: LocalDate): number {
  return first === null ? 0 : daysBetween(first, today);
}

export function computePatterns(input: MemoryInput): Patterns {
  const { today, expenses } = input;
  const from = addDays(today, -(MEMORY_LOOKBACK_DAYS - 1));
  const start = input.firstExpenseDate !== null && input.firstExpenseDate > from ? input.firstExpenseDate : from;
  const range: DateRange = { from: start, to: today };
  const days = daysBetween(start, today) + 1;
  const empty: Patterns = {
    status: 'not_enough_data',
    range,
    entryCount: expenses.length,
    averagePerDayMinor: 0,
    averagePerWeekMinor: 0,
    averagePerMonthMinor: 0,
    topCategories: [],
    busiestWeekday: null,
    topMerchants: [],
  };
  if (historyDays(input.firstExpenseDate, today) < PATTERN_MIN_DAYS || expenses.length < PATTERN_MIN_ENTRIES) return empty;

  const total = sum(expenses.map((row) => row.amountMinor));
  const perDay = Math.floor(total / days);

  const byCategory = new Map<string, { count: number; totalMinor: number }>();
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  const byMerchant = new Map<string, { name: string; count: number; totalMinor: number }>();
  for (const row of categoryRows(expenses)) {
    if (row.categoryId === null) continue;
    const entry = byCategory.get(row.categoryId) ?? { count: 0, totalMinor: 0 };
    byCategory.set(row.categoryId, { count: entry.count + 1, totalMinor: entry.totalMinor + row.amountMinor });
  }
  for (const row of expenses) {
    const weekday = dayOfWeek(row.date);
    byWeekday[weekday] = (byWeekday[weekday] ?? 0) + 1;
    if (row.merchantKey !== null && row.merchantKey !== '') {
      const entry = byMerchant.get(row.merchantKey) ?? { name: row.merchant ?? row.merchantKey, count: 0, totalMinor: 0 };
      byMerchant.set(row.merchantKey, { name: entry.name, count: entry.count + 1, totalMinor: entry.totalMinor + row.amountMinor });
    }
  }
  const most = Math.max(...byWeekday);
  const busiest = byWeekday.filter((count) => count === most).length === 1 ? byWeekday.indexOf(most) : null;

  return {
    status: 'ready',
    range,
    entryCount: expenses.length,
    averagePerDayMinor: perDay,
    averagePerWeekMinor: Math.floor((total * 7) / days),
    averagePerMonthMinor: Math.floor((total * 30) / days),
    topCategories: [...byCategory.entries()]
      .map(([categoryId, value]) => ({ categoryId, ...value }))
      .sort((a, b) => b.count - a.count || b.totalMinor - a.totalMinor || a.categoryId.localeCompare(b.categoryId))
      .slice(0, TOP_LIST_SIZE),
    busiestWeekday: busiest,
    topMerchants: [...byMerchant.entries()]
      .filter(([, value]) => value.count >= 2)
      .map(([merchantKey, value]) => ({ merchantKey, ...value }))
      .sort((a, b) => b.count - a.count || b.totalMinor - a.totalMinor || a.merchantKey.localeCompare(b.merchantKey))
      .slice(0, TOP_LIST_SIZE),
  };
}

interface WeekWindows {
  readonly current: DateRange;
  /** The same days of each earlier week that has full history, newest first. */
  readonly earlier: readonly DateRange[];
}

/** This week so far, and the same days of up to `BASELINE_WEEKS` earlier weeks with history. */
export function weekWindows(today: LocalDate, weekStart: Weekday, firstExpenseDate: LocalDate | null): WeekWindows {
  const start = weekStartOf(today, weekStart);
  const span = daysBetween(start, today);
  const earlier: DateRange[] = [];
  for (let back = 1; back <= BASELINE_WEEKS; back += 1) {
    const from = addDays(start, -7 * back);
    if (firstExpenseDate === null || firstExpenseDate > from) break;
    earlier.push({ from, to: addDays(from, span) });
  }
  return { current: { from: start, to: today }, earlier };
}

function totalIn(rows: readonly ExpenseRow[], range: DateRange, keep: (row: ExpenseRow) => boolean = () => true): number {
  return sum(rows.filter((row) => row.date >= range.from && row.date <= range.to && keep(row)).map((row) => row.amountMinor));
}

function countIn(rows: readonly ExpenseRow[], ranges: readonly DateRange[]): number {
  return rows.filter((row) => ranges.some((range) => row.date >= range.from && row.date <= range.to)).length;
}

function evidenceFor(rows: readonly ExpenseRow[], windows: WeekWindows): Evidence {
  const oldest = windows.earlier[windows.earlier.length - 1];
  const ranges = [windows.current, ...windows.earlier];
  return {
    method: SPENDING_MEMORY_METHOD,
    range: { from: oldest?.from ?? windows.current.from, to: windows.current.to },
    entryCount: countIn(rows, ranges),
    weeksOfHistory: windows.earlier.length,
  };
}

/** This week so far against the average of the same days of earlier weeks. */
export function weeklySpending(input: MemoryInput): Insight | null {
  const windows = weekWindows(input.today, input.weekStart, input.firstExpenseDate);
  if (windows.earlier.length < WEEKLY_MIN_WEEKS) return null;
  const currentMinor = totalIn(input.expenses, windows.current);
  const baselineMinor = Math.floor(sum(windows.earlier.map((range) => totalIn(input.expenses, range))) / windows.earlier.length);
  const changePercent = percentChange(currentMinor, baselineMinor);
  const difference = currentMinor - baselineMinor;
  let direction: 'up' | 'down' | 'steady' = 'steady';
  if (changePercent !== null && Math.abs(difference) >= scaleStep(WEEKLY_CHANGE_MIN_MINOR, input.currency)) {
    if (changePercent >= WEEKLY_CHANGE_PERCENT) direction = 'up';
    else if (changePercent <= -WEEKLY_CHANGE_PERCENT) direction = 'down';
  }
  return {
    type: 'weekly_spending',
    direction,
    currentMinor,
    baselineMinor,
    changePercent,
    week: windows.current,
    evidence: evidenceFor(input.expenses, windows),
  };
}

/** Non-essential categories this week well above the same days of earlier weeks; largest rise first. */
export function categoryChanges(input: MemoryInput): Insight[] {
  const windows = weekWindows(input.today, input.weekStart, input.firstExpenseDate);
  if (windows.earlier.length < WEEKLY_MIN_WEEKS) return [];
  const expenses = categoryRows(input.expenses);
  const ids = new Set(expenses.map((row) => row.categoryId).filter((id): id is string => id !== null));
  const found: Insight[] = [];
  for (const categoryId of ids) {
    if (isEssential(input.categories, categoryId)) continue;
    const inCategory = (row: ExpenseRow) => row.categoryId === categoryId;
    const currentMinor = totalIn(expenses, windows.current, inCategory);
    const baselineMinor = Math.floor(sum(windows.earlier.map((range) => totalIn(expenses, range, inCategory))) / windows.earlier.length);
    const changePercent = percentChange(currentMinor, baselineMinor);
    if (baselineMinor < scaleStep(CATEGORY_BASELINE_MIN_MINOR, input.currency) || changePercent === null) continue;
    if (changePercent < CATEGORY_CHANGE_PERCENT || currentMinor - baselineMinor < scaleStep(CATEGORY_CHANGE_MIN_MINOR, input.currency)) continue;
    const rows = expenses.filter(inCategory);
    found.push({ type: 'category_up', categoryId, currentMinor, baselineMinor, changePercent, week: windows.current, evidence: evidenceFor(rows, windows) });
  }
  return found.sort((a, b) => excess(b) - excess(a) || (a.type === 'category_up' && b.type === 'category_up' ? a.categoryId.localeCompare(b.categoryId) : 0)).slice(0, 2);
}

function excess(insight: Insight): number {
  return insight.type === 'category_up' ? insight.currentMinor - insight.baselineMinor : 0;
}

/** Median absolute deviation of integers. */
export function madInt(values: readonly number[]): number {
  const median = medianInt(values);
  return medianInt(values.map((value) => Math.abs(value - median)));
}

/**
 * Entries of the last 7 days far above the usual entry in their category: above the median plus
 * three times the spread (at least a tenth of the median), at least twice the median and at least
 * ৳500, against at least 8 entries of the 90 days before. Essentials are left out. A receipt's items
 * are held against their own categories; an entry is named once, for its largest unusual part.
 */
export function unusualExpenses(input: MemoryInput): Insight[] {
  const recentFrom = addDays(input.today, -(ANOMALY_RECENT_DAYS - 1));
  const baseline: DateRange = { from: addDays(recentFrom, -ANOMALY_BASELINE_DAYS), to: addDays(recentFrom, -1) };
  const found: Insight[] = [];
  const expenses = categoryRows(input.expenses);
  const byCategory = new Map<string, number[]>();
  for (const row of expenses) {
    if (row.categoryId === null || row.date < baseline.from || row.date > baseline.to) continue;
    const list = byCategory.get(row.categoryId) ?? [];
    list.push(row.amountMinor);
    byCategory.set(row.categoryId, list);
  }
  const named = new Set<string>();
  for (const row of [...expenses].sort((a, b) => b.amountMinor - a.amountMinor)) {
    if (named.has(row.id)) continue;
    if (row.date < recentFrom || row.categoryId === null || isEssential(input.categories, row.categoryId)) continue;
    const history = byCategory.get(row.categoryId);
    if (history === undefined || history.length < ANOMALY_MIN_ENTRIES) continue;
    const median = medianInt(history);
    const spread = Math.max(madInt(history), Math.floor(median / 10));
    if (row.amountMinor < scaleStep(ANOMALY_MIN_MINOR, input.currency) || row.amountMinor < 2 * median || row.amountMinor <= median + 3 * spread) continue;
    named.add(row.id);
    found.push({
      type: 'unusual_expense',
      transactionId: row.id,
      categoryId: row.categoryId,
      date: row.date,
      amountMinor: row.amountMinor,
      medianMinor: median,
      evidence: { method: SPENDING_MEMORY_METHOD, range: baseline, entryCount: history.length },
    });
  }
  return found.sort((a, b) => (a.type === 'unusual_expense' && b.type === 'unusual_expense' ? b.date.localeCompare(a.date) || a.transactionId.localeCompare(b.transactionId) : 0)).slice(0, 2);
}

export function computeMemory(input: MemoryInput): MemorySnapshot {
  const weekly = weeklySpending(input);
  return {
    method: SPENDING_MEMORY_METHOD,
    today: input.today,
    patterns: computePatterns(input),
    insights: [...(weekly === null ? [] : [weekly]), ...categoryChanges(input), ...unusualExpenses(input)],
  };
}

/** A key that names one insight for "Not now" (week-scoped, so a new week can show it again). */
export function insightKey(insight: Insight): string {
  switch (insight.type) {
    case 'weekly_spending':
      return `memory:weekly:${insight.week.from}`;
    case 'category_up':
      return `memory:category:${insight.categoryId}:${insight.week.from}`;
    case 'unusual_expense':
      return `memory:unusual:${insight.transactionId}`;
    default: {
      const never: never = insight;
      return never;
    }
  }
}

/** The one insight worth Home's Spending Memory slot (D-143), if any: unusual, then a rise, then "up". */
export function homeInsight(insights: readonly Insight[], dismissed: ReadonlySet<string>): Insight | null {
  const open = insights.filter((insight) => !dismissed.has(insightKey(insight)));
  return (
    open.find((insight) => insight.type === 'unusual_expense') ??
    open.find((insight) => insight.type === 'category_up') ??
    open.find((insight) => insight.type === 'weekly_spending' && insight.direction === 'up') ??
    null
  );
}
