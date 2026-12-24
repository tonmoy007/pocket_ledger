import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { z } from 'zod';

import { addDays, dayOfWeek, isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

/**
 * Pocket Check (SRS §23.5.2), method version 1: a weekly count of each money place that finds the
 * money that went untracked. Pure rules; the service saves.
 */
export const POCKET_CHECK_METHOD_VERSION = 1;

export const MONEY_PLACE_KINDS = ['cash', 'bkash', 'nagad', 'bank', 'other'] as const;
export type MoneyPlaceKind = (typeof MONEY_PLACE_KINDS)[number];
export const MONEY_PLACE_NAME_MAX = 40;
export const PARTY_NAME_MAX = 60;

export interface MoneyPlace {
  readonly id: string;
  readonly name: string;
  readonly kind: MoneyPlaceKind;
  readonly sortOrder: number;
  readonly archivedAt: string | null;
}

/** "Little was logged" below this weekly spending: the recheck bar is then a fixed ৳500. */
export const LOW_WEEK_SPEND_MINOR = 100_000;
export const LOW_WEEK_RECHECK_MINOR = 50_000;

export type CheckResult =
  /** The first count only sets the baseline. */
  | { readonly kind: 'baseline'; readonly countedMinor: number }
  | { readonly kind: 'matches'; readonly countedMinor: number; readonly expectedMinor: number }
  /** Less money than the records say: the difference went untracked. */
  | { readonly kind: 'untracked'; readonly countedMinor: number; readonly expectedMinor: number; readonly gapMinor: number }
  /** More money than the records say: offered as income or as money not counted before. */
  | { readonly kind: 'extra'; readonly countedMinor: number; readonly expectedMinor: number; readonly extraMinor: number };

/**
 * gap = expected − counted, where expected is money on hand from the previous count (SRS §23.3).
 * `expectedMinor` is null when there is no earlier count.
 */
export function compareCount(countedMinor: number, expectedMinor: number | null): CheckResult {
  if (expectedMinor === null) return { kind: 'baseline', countedMinor };
  const gap = expectedMinor - countedMinor;
  if (gap === 0) return { kind: 'matches', countedMinor, expectedMinor };
  if (gap > 0) return { kind: 'untracked', countedMinor, expectedMinor, gapMinor: gap };
  return { kind: 'extra', countedMinor, expectedMinor, extraMinor: -gap };
}

/**
 * A gap above half the week's logged spending, or above ৳500 when little was logged, asks the user
 * to count again before saving (SRS §23.5.2).
 */
export function needsRecheck(differenceMinor: number, weekSpendMinor: number, currency: CurrencyCode): boolean {
  const difference = Math.abs(differenceMinor);
  if (weekSpendMinor < scaleStep(LOW_WEEK_SPEND_MINOR, currency)) return difference > scaleStep(LOW_WEEK_RECHECK_MINOR, currency);
  return difference * 2 > weekSpendMinor;
}

const amount = z.number().int().positive().max(MAX_AMOUNT_MINOR);
const id = z.string().min(1).max(64);

/** One part of an untracked gap the user assigned with a chip. */
export const gapPartSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('category'), categoryId: id, amountMinor: amount }).strict(),
  /** "Don't know": an expense in the Untracked category. */
  z.object({ kind: z.literal('untracked'), amountMinor: amount }).strict(),
  /** "Lent / gave on credit": money lent to a named person or shop, not an expense. */
  z
    .object({
      kind: z.literal('lent'),
      partyName: z.string().trim().min(1).max(PARTY_NAME_MAX),
      amountMinor: amount,
    })
    .strict(),
]);
export type GapPart = z.infer<typeof gapPartSchema>;

export const extraChoiceSchema = z.enum(['income', 'not_counted_before']);
export type ExtraChoice = z.infer<typeof extraChoiceSchema>;

export const pocketCheckInputSchema = z
  .object({
    /** Made when the screen opens, so a second tap on Save writes nothing. */
    checkId: id,
    counts: z
      .array(z.object({ placeId: id, amountMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR) }).strict())
      .min(1)
      .max(20),
    /** What the screen showed as expected; the save is refused if the ledger moved since. */
    expectedMinor: z.number().int().min(-MAX_AMOUNT_MINOR).max(MAX_AMOUNT_MINOR).nullable(),
    parts: z.array(gapPartSchema).max(10),
    extra: extraChoiceSchema.nullable(),
    /** The user saw the recheck question and kept the count. */
    confirmedRecheck: z.boolean(),
  })
  .strict();
export type PocketCheckInput = z.infer<typeof pocketCheckInputSchema>;

export type PlanError = 'PARTS_EXCEED_GAP' | 'PARTS_WITHOUT_GAP' | 'EXTRA_WITHOUT_EXTRA' | 'DUPLICATE_PLACE';

export interface SavePlan {
  readonly result: CheckResult;
  /** Parts as the user assigned them, plus "Don't know" for whatever is left of the gap. */
  readonly parts: readonly GapPart[];
  /** Set for an extra the user said was income. */
  readonly incomeMinor: number | null;
}

export function sumCounts(counts: readonly { readonly amountMinor: number }[]): number {
  return counts.reduce((sum, count) => sum + count.amountMinor, 0);
}

/** Checks the user's assignment against the gap and fills the rest with "Don't know". */
export function planSave(input: PocketCheckInput, expectedMinor: number | null): { ok: true; plan: SavePlan } | { ok: false; error: PlanError } {
  const places = new Set(input.counts.map((count) => count.placeId));
  if (places.size !== input.counts.length) return { ok: false, error: 'DUPLICATE_PLACE' };
  const result = compareCount(sumCounts(input.counts), expectedMinor);
  if (result.kind !== 'untracked' && input.parts.length > 0) return { ok: false, error: 'PARTS_WITHOUT_GAP' };
  if (result.kind !== 'extra' && input.extra !== null) return { ok: false, error: 'EXTRA_WITHOUT_EXTRA' };

  if (result.kind === 'untracked') {
    const assigned = input.parts.reduce((sum, part) => sum + part.amountMinor, 0);
    if (assigned > result.gapMinor) return { ok: false, error: 'PARTS_EXCEED_GAP' };
    const rest = result.gapMinor - assigned;
    const parts: GapPart[] = rest > 0 ? [...input.parts, { kind: 'untracked', amountMinor: rest }] : [...input.parts];
    return { ok: true, plan: { result, parts, incomeMinor: null } };
  }
  if (result.kind === 'extra') {
    return { ok: true, plan: { result, parts: [], incomeMinor: input.extra === 'income' ? result.extraMinor : null } };
  }
  return { ok: true, plan: { result, parts: [], incomeMinor: null } };
}

/** Friday, as in SRS §23.5.2. 0 is Sunday. */
export const DEFAULT_POCKET_CHECK_DAY = 5;
/** The card shows from this local hour on the chosen day ("Friday evening"). */
export const POCKET_CHECK_CARD_HOUR = 16;
/** A count this recent means the week is done: no card. */
export const RECENT_CHECK_DAYS = 3;

/**
 * The Pocket Check card shows on the chosen weekday from the late afternoon, unless a count was
 * made in the last few days or the card was dismissed today. Skipping shows nothing until the
 * next week (SRS §23.5.2).
 */
export function pocketCheckDue(input: {
  readonly today: LocalDate;
  readonly hour: number;
  readonly checkDay: number;
  readonly lastCheckDate: LocalDate | null;
  readonly dismissedToday: boolean;
}): boolean {
  if (input.dismissedToday) return false;
  if (dayOfWeek(input.today) !== input.checkDay || input.hour < POCKET_CHECK_CARD_HOUR) return false;
  return input.lastCheckDate === null || input.lastCheckDate < addDays(input.today, -RECENT_CHECK_DAYS + 1);
}

/** A later entry dated inside an already counted week, offered against that week's Untracked entry. */
export interface BackdatedOffer {
  readonly transactionId: string;
  readonly amountMinor: number;
  readonly date: LocalDate;
  readonly checkId: string;
  readonly untrackedTransactionId: string;
  /** How much the Untracked entry would shrink: never below zero, never more than the entry. */
  readonly reduceByMinor: number;
}

export interface CountedWeek {
  readonly checkId: string;
  readonly asOfDate: LocalDate;
  readonly countedAt: string;
  /** The previous count's date: the counted week runs after it up to `asOfDate`. */
  readonly fromDate: LocalDate | null;
  readonly untracked: { readonly transactionId: string; readonly amountMinor: number } | null;
}

/**
 * Entries saved after a count but dated inside the week it counted (SRS §23.3): each is offered
 * against that week's Untracked entry. Nothing changes without the user's tap.
 */
export function backdatedOffers(
  weeks: readonly CountedWeek[],
  expenses: readonly { readonly id: string; readonly amountMinor: number; readonly date: LocalDate; readonly createdAt: string; readonly dismissed: boolean }[],
): BackdatedOffer[] {
  const offers: BackdatedOffer[] = [];
  const left = new Map<string, number>();
  for (const week of weeks) if (week.untracked !== null) left.set(week.checkId, week.untracked.amountMinor);
  for (const expense of expenses) {
    if (expense.dismissed || !isValidLocalDate(expense.date)) continue;
    const week = weeks.find(
      (candidate) =>
        candidate.untracked !== null &&
        expense.createdAt > candidate.countedAt &&
        expense.date <= candidate.asOfDate &&
        (candidate.fromDate === null || expense.date > candidate.fromDate),
    );
    if (week === undefined || week.untracked === null) continue;
    const remaining = left.get(week.checkId) ?? 0;
    if (remaining <= 0) continue;
    const reduceBy = Math.min(remaining, expense.amountMinor);
    left.set(week.checkId, remaining - reduceBy);
    offers.push({
      transactionId: expense.id,
      amountMinor: expense.amountMinor,
      date: expense.date,
      checkId: week.checkId,
      untrackedTransactionId: week.untracked.transactionId,
      reduceByMinor: reduceBy,
    });
  }
  return offers;
}
