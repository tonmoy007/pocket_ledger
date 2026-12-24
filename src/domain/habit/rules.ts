import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { z } from 'zod';

import { addDays, daysBetween, isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

/**
 * Nijer Niyom (my own rule, SRS §23.5.9): one if-then rule the user writes for themselves, for
 * one week. Progress is a rolling count ("5 of the last 7 days"), never a streak; a missed day gets
 * no message. Essentials are never offered for a rule (SRS §23.2 rule 6). Pure.
 */
export const RULE_DAYS = 7;
export const RULE_TYPES = ['per_purchase_cap', 'daily_cap', 'weekly_cap', 'no_spend_day'] as const;
export type RuleType = (typeof RULE_TYPES)[number];
export const RULE_STATUSES = ['active', 'kept', 'changed', 'dropped', 'ended'] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];

export const newRuleInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    ruleType: z.enum(RULE_TYPES),
    categoryId: z.string().min(1).max(64).nullable(),
    merchant: z.string().trim().max(120).nullable(),
    capMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR).nullable(),
    startsOn: z.string().refine(isValidLocalDate, 'Not a calendar date'),
  })
  .strict()
  .refine((value) => (value.categoryId === null) !== (value.merchant === null || value.merchant.length === 0), 'One target')
  .refine((value) => (value.ruleType === 'no_spend_day') === (value.capMinor === null), 'A cap unless no-spend days');

export type NewRuleInput = z.infer<typeof newRuleInputSchema>;

export interface HabitRule {
  readonly id: string;
  readonly ruleType: RuleType;
  readonly categoryId: string | null;
  readonly merchantKey: string | null;
  readonly merchant: string | null;
  readonly capMinor: number | null;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly status: RuleStatus;
}

export function endsOn(startsOn: LocalDate): LocalDate {
  return addDays(startsOn, RULE_DAYS - 1);
}

export interface RuleSpend {
  readonly date: LocalDate;
  readonly amountMinor: number;
}

export interface RuleProgress {
  /** Days so far, up to 7 (today counts while it is still going). */
  readonly daysSoFar: number;
  /** Days the rule held. */
  readonly keptDays: number;
  /** One flag per day from the start, oldest first: held or not. */
  readonly days: readonly { readonly date: LocalDate; readonly kept: boolean }[];
  /** The week is over: keep it, change it or drop it. */
  readonly finished: boolean;
  /** Spent so far this week against a weekly cap. */
  readonly weekSpentMinor: number;
}

/** How the week is going, from confirmed spending in the rule's target. */
export function ruleProgress(rule: HabitRule, spends: readonly RuleSpend[], today: LocalDate): RuleProgress {
  const last = today < rule.endsOn ? today : rule.endsOn;
  const count = today < rule.startsOn ? 0 : daysBetween(rule.startsOn, last) + 1;
  const days: { date: LocalDate; kept: boolean }[] = [];
  let running = 0;
  for (let index = 0; index < count; index += 1) {
    const date = addDays(rule.startsOn, index);
    const that = spends.filter((spend) => spend.date === date);
    const total = that.reduce((sum, spend) => sum + spend.amountMinor, 0);
    running += total;
    const cap = rule.capMinor ?? 0;
    let kept: boolean;
    switch (rule.ruleType) {
      case 'per_purchase_cap':
        kept = that.every((spend) => spend.amountMinor <= cap);
        break;
      case 'daily_cap':
        kept = total <= cap;
        break;
      case 'weekly_cap':
        kept = running <= cap;
        break;
      case 'no_spend_day':
        kept = total === 0;
        break;
      default: {
        const unknown: never = rule.ruleType;
        throw new Error(`Unknown rule ${String(unknown)}`);
      }
    }
    days.push({ date, kept });
  }
  return {
    daysSoFar: count,
    keptDays: days.filter((day) => day.kept).length,
    days,
    finished: today > rule.endsOn,
    weekSpentMinor: running,
  };
}

/**
 * A rule suggested from a weekly-cap idea or a story fact: the cap is the user's own usual week in
 * that category, rounded down to ৳50, so the suggestion is never stricter than what they chose.
 */
export function suggestedWeeklyCap(usualWeekMinor: number, currency: CurrencyCode): number | null {
  const step = scaleStep(5_000, currency);
  const cap = Math.floor(usualWeekMinor / step) * step;
  return cap > 0 ? cap : null;
}
