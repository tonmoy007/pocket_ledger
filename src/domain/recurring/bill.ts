import { z } from 'zod';

import { addDays, daysBetween, isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import type { TransactionType } from '@/domain/transaction/transaction';

import { dueDatesBetween, frequencySchema, nextDueOnOrAfter, MAX_INTERVAL_DAYS, type Frequency, type Schedule } from './schedule';
import { medianInt, spreadsMoreThan, within } from './stats';

/**
 * Something that repeats, created or confirmed by the user (SRS §6.5, §23.5.15): a bill or other
 * regular payment, or income such as a salary (D-255). `type` never changes after it is saved.
 */
export interface Bill {
  readonly id: string;
  readonly type: TransactionType;
  readonly name: string;
  /** The expected amount the user set. The usual amount is derived from payments. */
  readonly amountMinor: number;
  readonly categoryId: string | null;
  readonly merchant: string | null;
  readonly merchantKey: string | null;
  readonly frequency: Frequency;
  readonly intervalDays: number | null;
  /** First due date; the schedule counts from it. */
  readonly anchorDate: LocalDate;
  readonly nextDueDate: LocalDate;
  /** The user marked the amount as only a suggestion. */
  readonly isVariable: boolean;
  readonly remindDaysBefore: number;
  readonly origin: 'manual' | 'detected';
  readonly endedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const OCCURRENCE_STATES = ['open', 'paid', 'skipped', 'lapsed'] as const;
export type OccurrenceState = (typeof OCCURRENCE_STATES)[number];

export interface Occurrence {
  readonly id: string;
  readonly recurringId: string;
  readonly dueDate: LocalDate;
  readonly state: OccurrenceState;
  readonly transactionId: string | null;
  readonly updatedAt: string;
}

export function scheduleOf(bill: Pick<Bill, 'frequency' | 'intervalDays' | 'anchorDate'>): Schedule {
  return { frequency: bill.frequency, intervalDays: bill.intervalDays, anchor: bill.anchorDate };
}

export const REMIND_DAYS_MAX = 14;
export const DEFAULT_REMIND_DAYS = 3;
export const BILL_NAME_MAX = 60;

const localDateSchema = z.string().refine(isValidLocalDate, 'Not a calendar date');
const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => value.normalize('NFKC').replace(/\s+/g, ' ').trim())
    .transform((value) => (value.length === 0 ? null : value))
    .nullable();

const billFieldsSchema = z.object({
  name: z
    .string()
    .transform((value) => value.normalize('NFKC').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1).max(BILL_NAME_MAX)),
  amountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
  categoryId: z.string().min(1).max(64),
  merchant: optionalText(100),
  frequency: frequencySchema,
  intervalDays: z.number().int().min(1).max(MAX_INTERVAL_DAYS).nullable(),
  /** The next date it is due; the schedule continues from it. */
  nextDueDate: localDateSchema,
  isVariable: z.boolean(),
  remindDaysBefore: z.number().int().min(0).max(REMIND_DAYS_MAX),
});

function customNeedsInterval(value: { frequency: Frequency; intervalDays: number | null }, ctx: z.RefinementCtx): void {
  if ((value.frequency === 'custom') !== (value.intervalDays !== null)) {
    ctx.addIssue({ code: 'custom', path: ['intervalDays'], message: 'Only a custom frequency has an interval' });
  }
}

export const newBillInputSchema = billFieldsSchema
  .extend({ id: z.string().min(1).max(64), origin: z.enum(['manual', 'detected']), type: z.enum(['expense', 'income']).default('expense') })
  .strict()
  .superRefine(customNeedsInterval);
export type NewBillInput = z.input<typeof newBillInputSchema>;
export type NewBill = z.output<typeof newBillInputSchema>;

export const billEditInputSchema = billFieldsSchema
  .extend({ id: z.string().min(1).max(64), expectedUpdatedAt: z.string().min(1).max(40) })
  .strict()
  .superRefine(customNeedsInterval);
export type BillEditInput = z.input<typeof billEditInputSchema>;
export type BillEdit = z.output<typeof billEditInputSchema>;

export interface OccurrencePlan {
  readonly create: readonly { readonly dueDate: LocalDate; readonly state: 'open' | 'lapsed' }[];
  /** Open rows that a newer past due date replaces. */
  readonly lapse: readonly string[];
  /** The bill's next due date after the rows written: the first one not yet written. */
  readonly nextDueDate: LocalDate;
}

/**
 * Which due-date rows to write for a bill (SRS §23.5.15): rows exist only up to today plus the
 * lead time; of the due dates on or before today only the latest stays open, older ones are
 * lapsed, never paid.
 */
export function planOccurrences(
  bill: Pick<Bill, 'frequency' | 'intervalDays' | 'anchorDate' | 'remindDaysBefore'>,
  existing: { readonly latestDueDate: LocalDate | null; readonly openPast: readonly Pick<Occurrence, 'id' | 'dueDate'>[] },
  today: LocalDate,
): OccurrencePlan {
  const schedule = scheduleOf(bill);
  const horizon = addDays(today, bill.remindDaysBefore);
  const dates = dueDatesBetween(schedule, existing.latestDueDate, horizon);
  const pastNew = dates.filter((date) => date <= today);
  const newestPast = [...pastNew, ...existing.openPast.map((row) => row.dueDate)].sort().pop() ?? null;

  const create = dates.map((dueDate) => ({
    dueDate,
    state: dueDate <= today && dueDate !== newestPast ? ('lapsed' as const) : ('open' as const),
  }));
  const lapse = existing.openPast.filter((row) => row.dueDate <= today && row.dueDate !== newestPast).map((row) => row.id);
  const lastWritten = dates[dates.length - 1] ?? existing.latestDueDate;
  return { create, lapse, nextDueDate: lastWritten === null ? schedule.anchor : nextDueOnOrAfter(schedule, addDays(lastWritten, 1)) };
}

/** How many past payments the usual amount and the variable test look at (SRS §23.5.15). */
export const USUAL_WINDOW = 6;

export interface UsualAmount {
  /** Median of the last six payments, or the amount the user set before any payment. */
  readonly amountMinor: number;
  /** True when the user said so, or the last payments differ by more than 10%. */
  readonly isVariable: boolean;
  readonly minMinor: number;
  readonly maxMinor: number;
  /** How many payments it is based on (0: the amount the user set). */
  readonly basedOn: number;
}

/** `paidAmounts` newest first. */
export function usualAmount(bill: Pick<Bill, 'amountMinor' | 'isVariable'>, paidAmounts: readonly number[]): UsualAmount {
  const recent = paidAmounts.slice(0, USUAL_WINDOW);
  if (recent.length === 0) {
    return { amountMinor: bill.amountMinor, isVariable: bill.isVariable, minMinor: bill.amountMinor, maxMinor: bill.amountMinor, basedOn: 0 };
  }
  return {
    amountMinor: medianInt(recent),
    isVariable: bill.isVariable || (recent.length >= 3 && spreadsMoreThan(recent, 10)),
    minMinor: Math.min(...recent),
    maxMinor: Math.max(...recent),
    basedOn: recent.length,
  };
}

/** A live entry of the bill's own type that might already be this due date's payment. */
export interface MatchCandidate {
  readonly id: string;
  readonly date: LocalDate;
  readonly amountMinor: number;
  readonly merchantKey: string | null;
  readonly categoryId: string | null;
}

/** Days either side of the due date an existing entry may be (SRS §23.5.15). */
export const MATCH_WINDOW_DAYS = 5;

/**
 * The entry that looks like this due date's payment, if any: same payee (or category when the bill
 * has no payee), amount within 10% of the usual amount (or inside the last payments' range for a
 * variable bill), within 5 days of the due date. Nearest date first, then nearest amount. Only
 * offered to the user; never linked without their tap.
 */
export function findLikelyPayment(
  bill: Pick<Bill, 'merchantKey' | 'categoryId'>,
  dueDate: LocalDate,
  usual: UsualAmount,
  candidates: readonly MatchCandidate[],
): MatchCandidate | null {
  const fits = candidates.filter((entry) => {
    if (Math.abs(daysBetween(dueDate, entry.date)) > MATCH_WINDOW_DAYS) return false;
    const samePayee = bill.merchantKey !== null ? entry.merchantKey === bill.merchantKey : entry.categoryId === bill.categoryId;
    if (!samePayee) return false;
    if (within(entry.amountMinor, usual.amountMinor, 10)) return true;
    return (
      usual.isVariable &&
      usual.basedOn > 0 &&
      entry.amountMinor * 10 >= usual.minMinor * 9 &&
      entry.amountMinor * 10 <= usual.maxMinor * 11
    );
  });
  fits.sort(
    (a, b) =>
      Math.abs(daysBetween(dueDate, a.date)) - Math.abs(daysBetween(dueDate, b.date)) ||
      Math.abs(a.amountMinor - usual.amountMinor) - Math.abs(b.amountMinor - usual.amountMinor),
  );
  return fits[0] ?? null;
}

/** Where an open due date stands today. */
export type DueStage = 'upcoming' | 'due_today' | 'overdue';

export function dueStage(dueDate: LocalDate, today: LocalDate): DueStage {
  const days = daysBetween(today, dueDate);
  return days > 0 ? 'upcoming' : days === 0 ? 'due_today' : 'overdue';
}

/** An overdue bill is reminded on its due date and three days later, then only listed (SRS §23.5.15). */
export const OVERDUE_CARD_DAYS = 3;

/** True while an open due date earns a Home card: from the lead time before it to three days after. */
export function showsCard(dueDate: LocalDate, remindDaysBefore: number, today: LocalDate): boolean {
  const days = daysBetween(today, dueDate);
  return days <= remindDaysBefore && days >= -OVERDUE_CARD_DAYS;
}

/** Bills whose amount usually moves: the "Paid, different amount" button leads for them. */
export const VARIABLE_HINT_CATEGORIES: ReadonlySet<string> = new Set(['cat_utilities']);

/** A typed amount as positive poisha, or null. */
export function positiveAmount(parsed: number | null): number | null {
  return parsed !== null && parsed > 0 ? parsed : null;
}
