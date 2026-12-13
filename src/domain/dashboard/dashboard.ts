import { addDays, dayOfWeek, daysBetween, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { OpeningBalance, WeekStart } from '@/domain/settings/settings';
import type { DateRange } from '@/domain/transaction/transaction-query';

/** The period the Home screen summarizes. */
export const DASHBOARD_PERIODS = ['week', 'month'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

/** 0 = Sunday … 6 = Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const WEEK_START_DAY: Readonly<Record<Exclude<WeekStart, 'device'>, Weekday>> = { saturday: 6, sunday: 0, monday: 1 };

/** Used when the device does not report its first weekday. */
export const FALLBACK_WEEK_START: Weekday = 0;

/** The weekday a week starts on: the user's choice, else the device calendar (SRS §6.4, D-14). */
export function resolveWeekStart(setting: WeekStart, deviceFirstWeekday: Weekday | null): Weekday {
  if (setting === 'device') return deviceFirstWeekday ?? FALLBACK_WEEK_START;
  return WEEK_START_DAY[setting];
}

function monthRangeOf(year: number, month: number): DateRange {
  const from = makeLocalDate(year, month, 1);
  const next = makeLocalDate(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1);
  if (from === null || next === null) throw new RangeError('Month outside the supported calendar years');
  return { from, to: addDays(next, -1) };
}

/** The whole week or month that contains `today`, both ends included (future days too). */
export function currentPeriod(period: DashboardPeriod, today: LocalDate, weekStart: Weekday): DateRange {
  if (period === 'week') {
    const from = addDays(today, -((dayOfWeek(today) - weekStart + 7) % 7));
    return { from, to: addDays(from, 6) };
  }
  return monthRangeOf(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
}

/** The week or month before `range`. */
export function previousPeriod(period: DashboardPeriod, range: DateRange): DateRange {
  if (period === 'week') return { from: addDays(range.from, -7), to: addDays(range.from, -1) };
  const before = addDays(range.from, -1);
  return monthRangeOf(Number(before.slice(0, 4)), Number(before.slice(5, 7)));
}

export interface ComparisonRanges {
  /** From the start of the current period to today. */
  readonly current: DateRange;
  /** The same number of days from the start of the previous period, cut at its end. */
  readonly previous: DateRange;
}

/**
 * "So far this month" against the same days of last month, so the middle of a month is not
 * compared with a whole one. 31 March is compared with 1–28 February.
 */
export function comparisonRanges(period: DashboardPeriod, today: LocalDate, weekStart: Weekday): ComparisonRanges {
  const current = currentPeriod(period, today, weekStart);
  const previous = previousPeriod(period, current);
  const elapsed = daysBetween(current.from, today);
  const end = addDays(previous.from, elapsed);
  return {
    current: { from: current.from, to: today },
    previous: { from: previous.from, to: end > previous.to ? previous.to : end },
  };
}

export type BalanceFigure =
  | { readonly kind: 'balance'; readonly amountMinor: number; readonly since: LocalDate }
  | { readonly kind: 'net'; readonly amountMinor: number };

function safe(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Balance is outside the safe integer range');
  return value;
}

/**
 * SRS §6.1: with an opening balance, Balance = opening + income − expenses dated from the opening
 * date to today. Without one, the same figure over every date to today is "Net", never "Balance".
 * The totals passed in must already cover exactly that range.
 */
export function balanceFigure(
  openingBalance: OpeningBalance | null,
  totals: { readonly incomeMinor: number; readonly expenseMinor: number },
): BalanceFigure {
  const net = safe(totals.incomeMinor - totals.expenseMinor);
  if (openingBalance === null) return { kind: 'net', amountMinor: net };
  return { kind: 'balance', amountMinor: safe(openingBalance.amountMinor + net), since: openingBalance.date };
}

/** Whole-number percent change, or null when there is nothing to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export interface CategoryTotal {
  readonly categoryId: string | null;
  readonly name: string | null;
  readonly icon: string | null;
  readonly color: string | null;
  readonly isDefault: boolean;
  readonly totalMinor: number;
}

export interface CategoryBreakdown {
  /** Largest first, at most the limit. */
  readonly top: readonly CategoryTotal[];
  /** Everything after the top ones, summed. */
  readonly otherMinor: number;
  readonly totalMinor: number;
}

/** Keeps the largest categories and sums the rest, so the card stays short. */
export function breakdown(totals: readonly CategoryTotal[], limit: number): CategoryBreakdown {
  const sorted = [...totals].sort(
    (a, b) => b.totalMinor - a.totalMinor || (a.categoryId ?? '').localeCompare(b.categoryId ?? ''),
  );
  const top = sorted.slice(0, Math.max(0, limit));
  const otherMinor = safe(sorted.slice(top.length).reduce((sum, item) => sum + item.totalMinor, 0));
  const totalMinor = safe(top.reduce((sum, item) => sum + item.totalMinor, otherMinor));
  return { top, otherMinor, totalMinor };
}

/** Share of the total as a whole percent, for display only (never used as money). */
export function sharePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

/**
 * The three meters under Home's money card (D-182), each as a whole percent of what came in during
 * the range: spent, received (always all of it) and what is left. `null` when nothing came in, so
 * the card says "no income yet" instead of drawing a meter against nothing. Spending past income
 * fills the spent meter and leaves nothing.
 */
export type HeroMeters = { readonly spent: number; readonly received: number; readonly left: number };

export function heroMeters(expenseMinor: number, incomeMinor: number): HeroMeters | null {
  if (incomeMinor <= 0) return null;
  const spent = Math.min(100, sharePercent(Math.max(0, expenseMinor), incomeMinor));
  return { spent, received: 100, left: 100 - spent };
}
