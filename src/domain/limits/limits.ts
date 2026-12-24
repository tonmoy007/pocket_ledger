import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { z } from 'zod';

import { addDays, daysBetween, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

import {
  CLOSE_PERCENT,
  HALF_PERCENT,
  LIMIT_STEP_MINOR,
  PACE_ABOVE_PERCENT,
  PACE_FROM_DAY_OF_MONTH,
  PACE_FROM_DAY_OF_WEEK,
  REACHED_PERCENT,
} from './alert-levels';

/**
 * Limits on a category or a group, per month or week (D-113, D-142). A limit is the user's own
 * number: it never blocks saving, never turns red and never says "overspent" (SRS §23.2). Spend
 * counts confirmed, live expense entries by their date; Untracked counts only toward a limit on
 * Other (D-117).
 */

export const LIMIT_SCOPES = ['category', 'group'] as const;
export type LimitScope = (typeof LIMIT_SCOPES)[number];
export const LIMIT_PERIODS = ['month', 'week'] as const;
export type LimitPeriod = (typeof LIMIT_PERIODS)[number];
export const ALERT_LEVELS = ['half', 'close', 'reached', 'pace'] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

export interface LimitAlerts {
  readonly half: boolean;
  readonly close: boolean;
  readonly reached: boolean;
  readonly pace: boolean;
}

export interface Limit {
  readonly id: string;
  readonly scope: LimitScope;
  /** A category id or a group id, by `scope`. */
  readonly targetId: string;
  readonly period: LimitPeriod;
  readonly amountMinor: number;
  readonly alerts: LimitAlerts;
  readonly updatedAt: string;
}

export const limitInputSchema = z.object({
  id: z.string().min(1).max(64),
  scope: z.enum(LIMIT_SCOPES),
  targetId: z.string().min(1).max(64),
  period: z.enum(LIMIT_PERIODS),
  amountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
  alerts: z.object({ half: z.boolean(), close: z.boolean(), reached: z.boolean(), pace: z.boolean() }),
  /** Null for a new limit; the stored `updatedAt` when editing one. */
  expectedUpdatedAt: z.string().nullable(),
});
export type LimitInput = z.infer<typeof limitInputSchema>;

export interface PeriodRange {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** Whole percent of the limit, rounded down. Beyond 100 when past it. */
export function percentOf(spentMinor: number, limitMinor: number): number {
  if (limitMinor <= 0) return 0;
  return Math.floor((Math.max(0, spentMinor) * 100) / limitMinor);
}

export type MeterTone = 'calm' | 'amber';

/** Amber from the close level; there is no red (D-115). */
export function meterTone(percent: number): MeterTone {
  return percent >= CLOSE_PERCENT ? 'amber' : 'calm';
}

/**
 * Where the period total would end at today's pace: spent ÷ days so far × days in the period,
 * in integer poisha (rounded down). Null before the pace day, when it says nothing yet.
 */
export function projectedMinor(spentMinor: number, range: PeriodRange, today: LocalDate, period: LimitPeriod): number | null {
  const elapsed = daysBetween(range.from, today) + 1;
  const length = daysBetween(range.from, range.to) + 1;
  const fromDay = period === 'month' ? PACE_FROM_DAY_OF_MONTH : PACE_FROM_DAY_OF_WEEK;
  if (elapsed < fromDay || elapsed > length) return null;
  return Math.floor((spentMinor * length) / elapsed);
}

/** True when the projection is at least PACE_ABOVE_PERCENT above the limit and the limit is not yet reached. */
export function paceAhead(spentMinor: number, limitMinor: number, projection: number | null): boolean {
  if (projection === null || spentMinor >= limitMinor) return false;
  return projection * 100 >= limitMinor * (100 + PACE_ABOVE_PERCENT);
}

/** The levels this spend has reached, among those the user turned on. */
export function reachedLevels(
  limit: Pick<Limit, 'amountMinor' | 'alerts' | 'period'>,
  spentMinor: number,
  range: PeriodRange,
  today: LocalDate,
): AlertLevel[] {
  const percent = percentOf(spentMinor, limit.amountMinor);
  const levels: AlertLevel[] = [];
  if (limit.alerts.half && percent >= HALF_PERCENT) levels.push('half');
  if (limit.alerts.close && percent >= CLOSE_PERCENT) levels.push('close');
  if (limit.alerts.reached && percent >= REACHED_PERCENT) levels.push('reached');
  if (limit.alerts.pace && paceAhead(spentMinor, limit.amountMinor, projectedMinor(spentMinor, range, today, limit.period))) levels.push('pace');
  return levels;
}

const LEVEL_RANK: Readonly<Record<AlertLevel, number>> = { half: 1, pace: 2, close: 3, reached: 4 };

/**
 * The one level to show now: the strongest reached level that has not fired this period. Each
 * level fires at most once per limit per period (D-116), and a stronger one already fired hides
 * weaker ones (no "close" card after "reached").
 */
export function levelToFire(reached: readonly AlertLevel[], fired: ReadonlySet<AlertLevel>): AlertLevel | null {
  const strongestFired = Math.max(0, ...[...fired].map((level) => LEVEL_RANK[level]));
  const fresh = reached.filter((level) => !fired.has(level) && LEVEL_RANK[level] > strongestFired);
  if (fresh.length === 0) return null;
  return fresh.reduce((best, level) => (LEVEL_RANK[level] > LEVEL_RANK[best] ? level : best));
}

export interface MeterPreview {
  readonly limitMinor: number;
  readonly spentMinor: number;
  readonly afterMinor: number;
  readonly percentBefore: number;
  readonly percentAfter: number;
  /** How far past the limit this entry takes it; 0 when it stays within. */
  readonly pastByMinor: number;
  readonly tone: MeterTone;
  readonly leftAfterMinor: number;
}

/** The live meter on the entry and scan screens: where this amount would leave the limit (D-115). */
export function meterPreview(limitMinor: number, spentMinor: number, addMinor: number): MeterPreview {
  const add = Math.max(0, addMinor);
  const afterMinor = spentMinor + add;
  const percentAfter = percentOf(afterMinor, limitMinor);
  const wasPast = Math.max(0, spentMinor - limitMinor);
  const nowPast = Math.max(0, afterMinor - limitMinor);
  return {
    limitMinor,
    spentMinor,
    afterMinor,
    percentBefore: percentOf(spentMinor, limitMinor),
    percentAfter,
    pastByMinor: nowPast - wasPast,
    tone: meterTone(percentAfter),
    leftAfterMinor: Math.max(0, limitMinor - afterMinor),
  };
}

/** Rounds up to the next ৳500 step (scaled to the currency); at least one step. */
export function roundUpToStep(amountMinor: number, currency: CurrencyCode): number {
  const step = scaleStep(LIMIT_STEP_MINOR, currency);
  if (amountMinor <= 0) return step;
  return Math.ceil(amountMinor / step) * step;
}

/** Integer median: the lower middle for an even count, so it never invents half poisha. */
export function medianMinor(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
}

export type UsualResult =
  | { readonly status: 'ready'; readonly usualMinor: number; readonly suggestedMinor: number }
  | { readonly status: 'not_enough_data' }
  /** An essential gets no suggested number (D-116); the user may still set one. */
  | { readonly status: 'essential' };

/**
 * The suggested starting limit (D-114): the median of the past full periods, rounded up to ৳500.
 * "Not enough data yet" when the user's first entry is after the first of them (a ledger started
 * during that first period still counts), or nothing was spent in any of them.
 */
export function usualLimit(pastTotals: readonly number[], firstPeriodTo: LocalDate, historyFrom: LocalDate | null, currency: CurrencyCode): UsualResult {
  if (historyFrom === null || historyFrom > firstPeriodTo || pastTotals.length === 0) return { status: 'not_enough_data' };
  if (pastTotals.every((total) => total <= 0)) return { status: 'not_enough_data' };
  const usualMinor = medianMinor(pastTotals);
  return { status: 'ready', usualMinor, suggestedMinor: roundUpToStep(usualMinor, currency) };
}

/** The `count` full periods before `range`, oldest first. */
export function pastPeriods(period: LimitPeriod, range: PeriodRange, count: number): PeriodRange[] {
  const periods: PeriodRange[] = [];
  let current = range;
  for (let index = 0; index < count; index += 1) {
    current = period === 'week' ? { from: addDays(current.from, -7), to: addDays(current.from, -1) } : previousMonth(current);
    periods.unshift(current);
  }
  return periods;
}

function previousMonth(range: PeriodRange): PeriodRange {
  const to = addDays(range.from, -1);
  return { from: `${to.slice(0, 8)}01`, to };
}
