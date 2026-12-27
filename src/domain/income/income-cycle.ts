import { addDays, daysBetween, type LocalDate } from '@/domain/date/local-date';
import { addMonthsClamped, timesPerYear } from '@/domain/recurring/schedule';
import type { PlannedIncome } from '@/domain/income/planned-income';
import { medianInt, percentileInt, steadyInterval, within } from '@/domain/recurring/stats';

/**
 * The income-cycle detector (SRS §23.3), method version 1. Reads confirmed income entries only;
 * reconcile entries are never passed in. The average is never used.
 */
export const INCOME_METHOD_VERSION = 1;

export interface IncomeEvent {
  readonly date: LocalDate;
  readonly amountMinor: number;
}

export type IncomeCycle =
  /** At least three incomes of similar amount at a monthly or weekly interval. */
  | {
      readonly kind: 'regular';
      readonly frequency: 'monthly' | 'weekly';
      readonly nextDate: LocalDate;
      /** Day of the month for monthly pay. */
      readonly payDay: number | null;
      readonly usualAmountMinor: number;
      readonly basedOn: number;
      readonly lastDate: LocalDate;
      /** The expected day has passed without an income. */
      readonly late: boolean;
    }
  /** A cautious estimate from the gaps: the 75th percentile gap, the 25th percentile amount. */
  | {
      readonly kind: 'irregular';
      readonly nextDate: LocalDate;
      readonly longGapDays: number;
      readonly cautiousAmountMinor: number;
      readonly usualAmountMinor: number;
      readonly basedOn: number;
      readonly lastDate: LocalDate;
      readonly late: boolean;
    }
  /** Income the user said repeats (D-255): its own next date, before anything guessed from history. */
  | {
      readonly kind: 'repeating';
      readonly nextDate: LocalDate;
      readonly name: string;
      readonly usualAmountMinor: number;
      readonly basedOn: number;
      readonly late: boolean;
    }
  /** The user set the next income date; it always wins while it is today or later. */
  | { readonly kind: 'hand_set'; readonly nextDate: LocalDate; readonly usualAmountMinor: number | null; readonly basedOn: number }
  /** Too little history: the app asks for the next date instead. */
  | { readonly kind: 'not_enough_data'; readonly basedOn: number };

/** The irregular rule needs at least this many gaps (SRS §23.3). */
const MIN_IRREGULAR_GAPS = 4;
const MIN_REGULAR_EVENTS = 3;
/** Only this recent history is read: about two years. */
const HISTORY_EVENTS = 48;

function byDate(events: readonly IncomeEvent[]): IncomeEvent[] {
  return [...events].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Several incomes on one day count as one event of their total. */
function perDay(events: readonly IncomeEvent[]): IncomeEvent[] {
  const days = new Map<string, number>();
  for (const event of events) days.set(event.date, (days.get(event.date) ?? 0) + event.amountMinor);
  return byDate([...days].map(([date, amountMinor]) => ({ date, amountMinor })));
}

function gaps(events: readonly IncomeEvent[]): number[] {
  const result: number[] = [];
  for (let i = 1; i < events.length; i += 1) result.push(daysBetween((events[i - 1] as IncomeEvent).date, (events[i] as IncomeEvent).date));
  return result;
}

function regularCycle(events: readonly IncomeEvent[], today: LocalDate): IncomeCycle | null {
  // The largest set of incomes within 10% of one another (salary among side income).
  let best: IncomeEvent[] = [];
  for (const centre of new Set(events.map((event) => event.amountMinor))) {
    const members = events.filter((event) => within(event.amountMinor, centre, 10));
    if (members.length > best.length) best = members;
  }
  if (best.length < MIN_REGULAR_EVENTS) return null;
  const recent = best.slice(-12);
  const pattern = steadyInterval(gaps(recent));
  if (pattern === null || (pattern.kind !== 'monthly' && pattern.kind !== 'weekly')) return null;

  const last = recent[recent.length - 1] as IncomeEvent;
  const payDay = pattern.kind === 'monthly' ? medianInt(recent.map((event) => Number(event.date.slice(8, 10)))) : null;
  const nextDate = pattern.kind === 'monthly' ? addMonthsClamped(last.date, 1, payDay ?? undefined) : addDays(last.date, 7);
  return {
    kind: 'regular',
    frequency: pattern.kind,
    nextDate,
    payDay,
    usualAmountMinor: medianInt(recent.slice(-3).map((event) => event.amountMinor)),
    basedOn: recent.length,
    lastDate: last.date,
    late: nextDate < today,
  };
}

/** What a regular income found in the history is worth over a year, 10% below: the same salary typed a little lower still wins. */
function yearlyOf(cycle: IncomeCycle): number {
  if (cycle.kind !== 'regular') return 0;
  return Math.floor((cycle.usualAmountMinor * timesPerYear(cycle.frequency, null) * 9) / 10);
}

/**
 * Next expected income. `handSetDate` (the user's own date) wins while it is today or later, then
 * `planned` (income the user said repeats), unless the history shows a regular income worth more.
 * Income events dated after today are ignored.
 */
export function incomeCycle(events: readonly IncomeEvent[], today: LocalDate, handSetDate: LocalDate | null, planned: PlannedIncome | null = null): IncomeCycle {
  const history = perDay(events.filter((event) => event.date <= today)).slice(-HISTORY_EVENTS);
  const usual = history.length > 0 ? medianInt(history.slice(-3).map((event) => event.amountMinor)) : null;

  if (handSetDate !== null && handSetDate >= today) {
    return { kind: 'hand_set', nextDate: handSetDate, usualAmountMinor: usual, basedOn: history.length };
  }

  const regular = regularCycle(history, today);
  if (planned !== null && (regular === null || planned.yearlyMinor >= yearlyOf(regular))) {
    return {
      kind: 'repeating',
      nextDate: planned.nextDate,
      name: planned.name,
      usualAmountMinor: planned.amountMinor,
      basedOn: history.length,
      late: planned.nextDate < today,
    };
  }
  if (regular !== null) return regular;

  const allGaps = gaps(history);
  if (allGaps.length < MIN_IRREGULAR_GAPS || usual === null) return { kind: 'not_enough_data', basedOn: history.length };
  const last = history[history.length - 1] as IncomeEvent;
  const longGap = percentileInt(allGaps, 75);
  const nextDate = addDays(last.date, longGap);
  return {
    kind: 'irregular',
    nextDate,
    longGapDays: longGap,
    cautiousAmountMinor: percentileInt(history.map((event) => event.amountMinor), 25),
    usualAmountMinor: usual,
    basedOn: history.length,
    lastDate: last.date,
    late: nextDate < today,
  };
}

/** Days until the next income, at least 1 (D-50): a late income still counts as tomorrow. */
export function daysUntilIncome(cycle: IncomeCycle, today: LocalDate): number | null {
  if (cycle.kind === 'not_enough_data') return null;
  return Math.max(1, daysBetween(today, cycle.nextDate));
}
