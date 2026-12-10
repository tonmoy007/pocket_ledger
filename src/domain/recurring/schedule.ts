import { z } from 'zod';

import { addDays, daysBetween, isValidLocalDate, makeLocalDate, type LocalDate } from '@/domain/date/local-date';

/** How often a bill is due (SRS §6.5). `custom` repeats every `intervalDays` days. */
export const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly', 'custom'] as const;
export const frequencySchema = z.enum(FREQUENCIES);
export type Frequency = z.infer<typeof frequencySchema>;

/** Longest custom interval: a little over two years. */
export const MAX_INTERVAL_DAYS = 800;

export interface Schedule {
  readonly frequency: Frequency;
  /** Required for `custom` only. */
  readonly intervalDays: number | null;
  /** The first due date. Every later one is counted from it, so a 31st stays the month's last day. */
  readonly anchor: LocalDate;
}

const MONTHS: Partial<Record<Frequency, number>> = { monthly: 1, quarterly: 3, yearly: 12 };

function parts(date: LocalDate): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return [y, m, d];
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The calendar date `months` months after `date`, on the same day of the month, or the month's
 * last day when it is shorter (31 January + 1 month = 28 or 29 February).
 */
export function addMonthsClamped(date: LocalDate, months: number, day?: number): LocalDate {
  const [y, m, d] = parts(date);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const wanted = day ?? d;
  const result = makeLocalDate(year, month, Math.min(wanted, daysInMonth(year, month)));
  if (result === null) throw new RangeError('addMonthsClamped went outside the supported calendar years');
  return result;
}

/** The `index`-th due date of a schedule (0 is the anchor). */
export function dueDateAt(schedule: Schedule, index: number): LocalDate {
  const months = MONTHS[schedule.frequency];
  if (months !== undefined) return addMonthsClamped(schedule.anchor, index * months);
  return addDays(schedule.anchor, index * stepDays(schedule));
}

function stepDays(schedule: Schedule): number {
  if (schedule.frequency === 'weekly') return 7;
  if (schedule.frequency === 'custom' && schedule.intervalDays !== null && schedule.intervalDays > 0) return schedule.intervalDays;
  throw new RangeError('A custom schedule needs a positive interval');
}

/** Rough length of one period in days, for tolerances and yearly costs. */
export function approximatePeriodDays(frequency: Frequency, intervalDays: number | null): number {
  switch (frequency) {
    case 'weekly':
      return 7;
    case 'monthly':
      return 30;
    case 'quarterly':
      return 91;
    case 'yearly':
      return 365;
    case 'custom':
      return intervalDays ?? 30;
  }
}

/** How many times a year a bill is due, for the yearly cost of a subscription. Rounded down. */
export function timesPerYear(frequency: Frequency, intervalDays: number | null): number {
  switch (frequency) {
    case 'weekly':
      return 52;
    case 'monthly':
      return 12;
    case 'quarterly':
      return 4;
    case 'yearly':
      return 1;
    case 'custom':
      return intervalDays !== null && intervalDays > 0 ? Math.floor(365 / intervalDays) : 0;
  }
}

/** At most this many due dates are produced in one call: about eight years of a weekly bill. */
export const MAX_DUE_DATES = 420;

/**
 * Due dates of the schedule after `after` (exclusive, or from the anchor when null) up to `until`
 * (inclusive), oldest first.
 */
export function dueDatesBetween(schedule: Schedule, after: LocalDate | null, until: LocalDate): LocalDate[] {
  if (!isValidLocalDate(schedule.anchor) || !isValidLocalDate(until)) throw new RangeError('Not a calendar date');
  const result: LocalDate[] = [];
  let index = 0;
  // Jump close to `after` for long histories instead of walking from the anchor one step at a time.
  if (after !== null && after > schedule.anchor) {
    const approx = Math.floor(daysBetween(schedule.anchor, after) / approximatePeriodDays(schedule.frequency, schedule.intervalDays));
    index = Math.max(0, approx - 2);
  }
  for (let guard = 0; guard < MAX_DUE_DATES * 4 && result.length < MAX_DUE_DATES; guard += 1, index += 1) {
    const date = dueDateAt(schedule, index);
    if (date > until) break;
    if (after === null || date > after) result.push(date);
  }
  return result;
}

/** The first due date on or after `from`. */
export function nextDueOnOrAfter(schedule: Schedule, from: LocalDate): LocalDate {
  if (schedule.anchor >= from) return schedule.anchor;
  const approx = Math.floor(daysBetween(schedule.anchor, from) / approximatePeriodDays(schedule.frequency, schedule.intervalDays));
  for (let index = Math.max(0, approx - 2); ; index += 1) {
    const date = dueDateAt(schedule, index);
    if (date >= from) return date;
  }
}
