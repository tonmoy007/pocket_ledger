import { addDays, daysBetween, type LocalDate } from '@/domain/date/local-date';
import { medianInt } from '@/domain/recurring/stats';

import { sameKind, type ItemAmount } from './amount';

/**
 * When an item is usually bought, and whether it is time to suggest it (D-228 to D-231). Plain rules
 * over purchases the user confirmed. It knows what was bought, never what is left at home, so it only
 * ever says how often and when last.
 */

/** Two purchases give one gap, which proves nothing. */
export const MIN_DAYS_BOUGHT = 3;
const GAPS_USED = 8;
/** At least this share of the gaps must be close to the usual one. */
const STEADY_PERCENT = 60;
const NEAR_PERCENT = 35;
const NEAR_DAYS = 2;
/** Never before this share of the gap has passed. */
const EARLIEST_PERCENT = 60;
const MAX_LEAD_DAYS = 7;
/** Without enough trips to know better. */
const DEFAULT_TRIP_DAYS = 7;
/** Bought this often, it goes to "Often bought" instead, which says nothing about timing. */
const OFTEN_MAX_DAYS = 2;
const MIN_HIDE_DAYS = 3;
/** Skipped this many times in a row, it stays away until it is bought again. */
export const MAX_SKIPS = 2;

export interface BoughtOn {
  readonly boughtOn: LocalDate;
  readonly amount: ItemAmount | null;
}

/** One day's shopping of an item. Its amount is null when any part of it is unknown. */
interface Day {
  readonly date: LocalDate;
  readonly amount: ItemAmount | null;
}

/** Days it was bought, oldest first. Several purchases on one day are one. */
function byDay(purchases: readonly BoughtOn[]): Day[] {
  const days = new Map<LocalDate, ItemAmount | null>();
  for (const { boughtOn, amount } of purchases) {
    const own = days.get(boughtOn);
    if (own === undefined) days.set(boughtOn, amount);
    else days.set(boughtOn, own !== null && amount !== null && sameKind(own, amount) ? { base: own.base + amount.base, unit: own.unit } : null);
  }
  return [...days].map(([date, amount]) => ({ date, amount })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

function gapsOf(dates: readonly LocalDate[]): number[] {
  return dates.slice(1).map((date, index) => daysBetween(dates[index] as LocalDate, date));
}

/** Most of the gaps are within 35% of the usual one, or within two days of it. */
function isSteady(gaps: readonly number[], usual: number): boolean {
  const near = gaps.filter((gap) => Math.abs(gap - usual) <= NEAR_DAYS || Math.abs(gap - usual) * 100 <= usual * NEAR_PERCENT);
  return near.length * 100 >= gaps.length * STEADY_PERCENT;
}

export interface Rhythm {
  readonly times: number;
  readonly lastOn: LocalDate;
  /** Usual days between purchases, as shown. */
  readonly everyDays: number;
  /** Days the last purchase should last: longer than usual after a bigger one. */
  readonly nextInDays: number;
  /** The user set it. */
  readonly own: boolean;
  /** The days behind it, newest first. */
  readonly dates: readonly LocalDate[];
}

/**
 * The rhythm of one item, or null when there is too little history or no steady gap. With amounts on
 * every day used, the gap follows the amount: twice as much rice lasts about twice as long.
 */
export function rhythmOf(purchases: readonly BoughtOn[], ownDays: number | null): Rhythm | null {
  const days = byDay(purchases).slice(-(GAPS_USED + 1));
  const last = days.at(-1);
  if (last === undefined) return null;
  const facts = { times: days.length, lastOn: last.date, dates: days.map((day) => day.date).reverse() };
  if (ownDays !== null) return { ...facts, everyDays: ownDays, nextInDays: ownDays, own: true };
  if (days.length < MIN_DAYS_BOUGHT) return null;

  const gaps = gapsOf(facts.dates.slice().reverse());
  const everyDays = medianInt(gaps);
  const amounts = days.map((day) => day.amount);
  const lastAmount = last.amount;
  if (lastAmount !== null && amounts.every((amount) => amount !== null && sameKind(amount, lastAmount))) {
    // What each gap would have been for the last amount: gap × last ÷ amount bought at its start.
    const scaled = gaps.map((gap, index) => Math.max(1, Math.round((gap * lastAmount.base) / (amounts[index] as ItemAmount).base)));
    const usual = medianInt(scaled);
    if (isSteady(scaled, usual)) return { ...facts, everyDays, nextInDays: usual, own: false };
  }
  return isSteady(gaps, everyDays) ? { ...facts, everyDays, nextInDays: everyDays, own: false } : null;
}

/** Usual days between shopping trips, 1 to 7: how far ahead a suggestion is useful. */
export function tripLead(tripDates: readonly LocalDate[]): number {
  const dates = [...new Set(tripDates)].sort().slice(-(GAPS_USED + 1));
  if (dates.length < MIN_DAYS_BOUGHT) return DEFAULT_TRIP_DAYS;
  return Math.min(MAX_LEAD_DAYS, Math.max(1, medianInt(gapsOf(dates))));
}

export type SuggestState = 'due' | 'often' | 'no';

export interface SuggestInput {
  readonly rhythm: Rhythm;
  readonly today: LocalDate;
  readonly leadDays: number;
  readonly hiddenUntil: LocalDate | null;
  readonly skips: number;
}

/** Bought about every day: worth a quick button, not a reminder. */
export function isOften(rhythm: Rhythm): boolean {
  return !rhythm.own && rhythm.everyDays <= OFTEN_MAX_DAYS;
}

/** Days past the expected day; negative while it is still ahead. */
export function overdueDays(rhythm: Rhythm, today: LocalDate): number {
  return daysBetween(rhythm.lastOn, today) - rhythm.nextInDays;
}

/**
 * Not bought for twice the usual time: probably given up, or bought elsewhere. Days the user set
 * themselves are a request, so those never run out (D-240).
 */
function hasStopped(rhythm: Rhythm, today: LocalDate): boolean {
  return !rhythm.own && daysBetween(rhythm.lastOn, today) > rhythm.nextInDays * 2;
}

/** Why an item that has a rhythm is kept out of the suggestions for now, to say on its page. */
export type Quiet = { readonly why: 'stopped' } | { readonly why: 'hidden'; readonly until: LocalDate | null };

export function quietReason({ rhythm, today, hiddenUntil, skips }: Omit<SuggestInput, 'leadDays'>): Quiet | null {
  if (hasStopped(rhythm, today)) return { why: 'stopped' };
  if (isOften(rhythm)) return null;
  if (skips >= MAX_SKIPS) return { why: 'hidden', until: null };
  return hiddenUntil !== null && today < hiddenUntil ? { why: 'hidden', until: hiddenUntil } : null;
}

export function suggestState({ rhythm, today, leadDays, hiddenUntil, skips }: SuggestInput): SuggestState {
  const since = daysBetween(rhythm.lastOn, today);
  if (since < 0 || hasStopped(rhythm, today)) return 'no';
  if (isOften(rhythm)) return 'often';
  if (skips >= MAX_SKIPS || (hiddenUntil !== null && today < hiddenUntil)) return 'no';
  const early = since * 100 < rhythm.nextInDays * EARLIEST_PERCENT;
  return !early && since >= rhythm.nextInDays - leadDays ? 'due' : 'no';
}

/** "Not now" hides an item for half its usual gap, at least three days. */
export function hideUntil(rhythm: Rhythm, today: LocalDate): LocalDate {
  return addDays(today, Math.max(MIN_HIDE_DAYS, Math.ceil(rhythm.nextInDays / 2)));
}
