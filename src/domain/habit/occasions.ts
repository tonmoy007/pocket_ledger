import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { z } from 'zod';

import { addDays, daysBetween, isValidLocalDate, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

/**
 * Eid Tohobil (seasonal funds, SRS §23.5.4), method version 1. Pure.
 *
 * The bundled table holds estimated dates for Bangladesh, 2025 to 2036. Hijri dates are the
 * published Umm al-Qura estimates plus one day, because Bangladesh usually sights the moon a day
 * after Saudi Arabia; they are estimates and are matched within ±2 days. A date the user edits
 * always wins. No network lookup. Maintainer: the PocketLedger owner; refreshed with app updates
 * (`docs/milestones/m7-m6-session8.md`).
 */
export const OCCASIONS_TABLE_VERSION = 1;
export const OCCASIONS_MAINTAINER = 'PocketLedger owner';
/** The card appears this many weeks before an occasion that is turned on. */
export const OCCASION_CARD_WEEKS = 12;
/** Last year's spending is read from this window around last year's date. */
export const COST_WINDOW_BEFORE_DAYS = 21;
export const COST_WINDOW_AFTER_DAYS = 3;
/** Baseline: the average day of this many days before the window. */
export const COST_BASELINE_DAYS = 60;
/** Weekly amounts round up to ৳50. */
export const WEEKLY_STEP_MINOR = 5_000;
/** Hijri occasions match an entry date within this many days of the table date. */
export const HIJRI_TOLERANCE_DAYS = 2;
export const OCCASION_NAME_MAX = 40;

export const BUNDLED_OCCASIONS = ['eid_ul_fitr', 'eid_ul_adha', 'pohela_boishakh', 'school_year'] as const;
export type BundledOccasion = (typeof BUNDLED_OCCASIONS)[number];

const HIJRI_DATES: Readonly<Record<'eid_ul_fitr' | 'eid_ul_adha', readonly LocalDate[]>> = {
  eid_ul_fitr: [
    '2025-03-31',
    '2026-03-21',
    '2027-03-10',
    '2028-02-27',
    '2029-02-15',
    '2030-02-05',
    '2031-01-25',
    '2032-01-15',
    '2033-01-03',
    '2033-12-24',
    '2034-12-13',
    '2035-12-02',
    '2036-11-20',
  ],
  eid_ul_adha: [
    '2025-06-07',
    '2026-05-28',
    '2027-05-17',
    '2028-05-06',
    '2029-04-25',
    '2030-04-14',
    '2031-04-03',
    '2032-03-23',
    '2033-03-12',
    '2034-03-02',
    '2035-02-19',
    '2036-02-08',
  ],
};

/** Fixed Gregorian dates: Pohela Boishakh is 14 April in Bangladesh; the school year starts in January. */
const FIXED: Readonly<Record<'pohela_boishakh' | 'school_year', { month: number; day: number }>> = {
  pohela_boishakh: { month: 4, day: 14 },
  school_year: { month: 1, day: 1 },
};

export function isHijri(key: BundledOccasion): boolean {
  return key === 'eid_ul_fitr' || key === 'eid_ul_adha';
}

/** Every table date of a bundled occasion between two dates, oldest first. */
export function bundledDates(key: BundledOccasion, from: LocalDate, to: LocalDate): LocalDate[] {
  if (key === 'eid_ul_fitr' || key === 'eid_ul_adha') return HIJRI_DATES[key].filter((date) => date >= from && date <= to);
  const { month, day } = FIXED[key];
  const dates: LocalDate[] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    const date = makeLocalDate(year, month, day);
    if (date !== null && date >= from && date <= to) dates.push(date);
  }
  return dates;
}

export interface Occasion {
  readonly id: string;
  readonly bundledKey: BundledOccasion | null;
  /** The user's name for their own occasion; null for bundled ones (localised). */
  readonly name: string | null;
  readonly enabled: boolean;
  /** The user's date: for a bundled occasion it replaces the table's date nearest to it. */
  readonly dateOverride: LocalDate | null;
  readonly repeatsYearly: boolean;
  readonly potId: string | null;
}

function plusYears(date: LocalDate, years: number): LocalDate | null {
  const year = Number(date.slice(0, 4)) + years;
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  // 29 February moves to 28 February in a year that has none.
  return makeLocalDate(year, month, day) ?? makeLocalDate(year, month, day - 1);
}

/** Occurrences of an occasion between two dates, with the user's edited date winning. */
export function occurrences(occasion: Occasion, from: LocalDate, to: LocalDate): LocalDate[] {
  const override = occasion.dateOverride;
  if (occasion.bundledKey === null) {
    if (override === null) return [];
    const dates: LocalDate[] = [];
    if (!occasion.repeatsYearly) return override >= from && override <= to ? [override] : [];
    for (let years = -12; years <= 12; years += 1) {
      const date = plusYears(override, years);
      if (date !== null && date >= from && date <= to) dates.push(date);
    }
    return dates;
  }
  const table = bundledDates(occasion.bundledKey, addDays(from, -40), addDays(to, 40));
  // The edited date replaces the table date within 40 days of it (one occurrence a year at most).
  const replaced = override === null ? table : table.filter((date) => Math.abs(daysBetween(date, override)) > 40);
  return [...replaced, ...(override === null ? [] : [override])].filter((date) => date >= from && date <= to).sort();
}

/** The next date on or after today, within the table's ten years. */
export function nextOccurrence(occasion: Occasion, today: LocalDate): LocalDate | null {
  return occurrences(occasion, today, addDays(today, 3_700))[0] ?? null;
}

/** The occurrence before `next`, about a year earlier, for "last year's cost". */
export function previousOccurrence(occasion: Occasion, next: LocalDate): LocalDate | null {
  const found = occurrences(occasion, addDays(next, -400), addDays(next, -300));
  return found[found.length - 1] ?? null;
}

export function weeksLeft(today: LocalDate, date: LocalDate): number {
  return Math.max(1, Math.ceil(daysBetween(today, date) / 7));
}

/** Target ÷ weeks left, rounded up to ৳50 (SRS §23.5.4). Integer arithmetic. */
export function weeklyAmount(targetMinor: number, today: LocalDate, date: LocalDate, currency: CurrencyCode): number {
  const weeks = weeksLeft(today, date);
  const step = scaleStep(WEEKLY_STEP_MINOR, currency);
  const perWeek = Math.ceil(targetMinor / weeks);
  return Math.min(MAX_AMOUNT_MINOR, Math.ceil(perWeek / step) * step);
}

/** The card shows from 12 weeks before an occasion that is on and has no fund for that date yet. */
export function cardDue(next: LocalDate | null, today: LocalDate, fundDate: LocalDate | null): boolean {
  if (next === null || next < today) return false;
  if (fundDate !== null && Math.abs(daysBetween(fundDate, next)) <= HIJRI_TOLERANCE_DAYS) return false;
  return daysBetween(today, next) <= OCCASION_CARD_WEEKS * 7;
}

export interface CostEntry {
  readonly id: string;
  readonly date: LocalDate;
  readonly amountMinor: number;
  readonly categoryId: string | null;
}

export interface LastYearCost {
  readonly window: { readonly from: LocalDate; readonly to: LocalDate };
  /** Spending in the window above the usual for that many days; 0 when nothing stood out. */
  readonly extraMinor: number;
  readonly baselinePerDayMinor: number;
  /** Every entry of the window, largest first; the user can remove any. */
  readonly entries: readonly CostEntry[];
  /** The largest entries that together reach the extra spending: preselected. */
  readonly preselected: readonly string[];
}

export function costWindow(lastDate: LocalDate): { from: LocalDate; to: LocalDate } {
  return { from: addDays(lastDate, -COST_WINDOW_BEFORE_DAYS), to: addDays(lastDate, COST_WINDOW_AFTER_DAYS) };
}

/**
 * Last year's cost (SRS §23.5.4): spending above the user's baseline in a window around last year's
 * date. The baseline is the average day of the 60 days before the window. Below a full baseline
 * (no entries before the window) the user types a target instead: `null`.
 */
export function lastYearCost(lastDate: LocalDate, windowEntries: readonly CostEntry[], baselineTotalMinor: number, baselineDays: number): LastYearCost | null {
  if (baselineDays < COST_BASELINE_DAYS) return null;
  const window = costWindow(lastDate);
  const days = daysBetween(window.from, window.to) + 1;
  const baselinePerDayMinor = Math.floor(baselineTotalMinor / baselineDays);
  const entries = [...windowEntries]
    .filter((entry) => entry.date >= window.from && entry.date <= window.to)
    .sort((a, b) => b.amountMinor - a.amountMinor || a.id.localeCompare(b.id));
  const total = entries.reduce((sum, entry) => sum + entry.amountMinor, 0);
  const extraMinor = Math.max(0, total - baselinePerDayMinor * days);
  const preselected: string[] = [];
  let reached = 0;
  for (const entry of entries) {
    if (reached >= extraMinor) break;
    preselected.push(entry.id);
    reached += entry.amountMinor;
  }
  return { window, extraMinor, baselinePerDayMinor, entries, preselected };
}

export const occasionInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().trim().min(1).max(OCCASION_NAME_MAX),
    date: z.string().refine(isValidLocalDate, 'Not a calendar date'),
    repeatsYearly: z.boolean(),
  })
  .strict();

export const fundInputSchema = z
  .object({
    occasionId: z.string().min(1).max(64),
    potId: z.string().min(1).max(64),
    targetMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    date: z.string().refine(isValidLocalDate, 'Not a calendar date'),
  })
  .strict();

/**
 * Zakat helper (SRS §23.5.11): 2.5% of an amount the user enters, rounded to the nearest poisha.
 * The app gives no religious ruling and has no nisab table.
 */
export function zakatOf(amountMinor: number): number {
  return Math.floor((amountMinor * 25 + 500) / 1000);
}
