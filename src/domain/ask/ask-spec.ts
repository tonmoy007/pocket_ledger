import { z } from 'zod';

import { daysBetween, isValidLocalDate } from '@/domain/date/local-date';

/**
 * Ask Your Money (SRS §10): the only questions the app answers, as a validated specification. The
 * parser (or, later, a model) produces a candidate; this schema is checked before any query runs,
 * and each intent maps to one reviewed handler. No SQL is ever built from the question.
 */
export const ASK_INTENTS = [
  'total_spending',
  'category_spending',
  'merchant_spending',
  'total_income',
  'largest_expenses',
  'compare_periods',
  'top_category_increase',
] as const;
export type AskIntent = (typeof ASK_INTENTS)[number];

/** At most a little over five years in one question. */
export const ASK_MAX_RANGE_DAYS = 366 * 5;
export const ASK_MAX_TOP = 10;
export const ASK_MAX_QUESTION = 200;

const localDate = z.string().refine(isValidLocalDate, 'Not a calendar date');
const rangeSchema = z
  .object({ from: localDate, to: localDate })
  .strict()
  .refine((range) => range.from <= range.to && daysBetween(range.from, range.to) < ASK_MAX_RANGE_DAYS, 'Range is reversed or too long');
const id = z.string().min(1).max(80);

export const askSpecSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('total_spending'), range: rangeSchema }).strict(),
  z.object({ intent: z.literal('category_spending'), range: rangeSchema, categoryId: id }).strict(),
  z.object({ intent: z.literal('merchant_spending'), range: rangeSchema, merchantKey: z.string().min(1).max(100), merchant: z.string().min(1).max(100) }).strict(),
  z.object({ intent: z.literal('total_income'), range: rangeSchema }).strict(),
  z.object({ intent: z.literal('largest_expenses'), range: rangeSchema, top: z.number().int().min(1).max(ASK_MAX_TOP) }).strict(),
  z.object({ intent: z.literal('compare_periods'), range: rangeSchema, previous: rangeSchema }).strict(),
  z.object({ intent: z.literal('top_category_increase'), range: rangeSchema, previous: rangeSchema }).strict(),
]);

export type AskSpec = z.infer<typeof askSpecSchema>;

/** What the parser makes of a question (SRS §10.3: understandable when it cannot be interpreted). */
export type AskParse =
  | { readonly status: 'success'; readonly spec: AskSpec; readonly assumedRange: boolean }
  | {
      readonly status: 'needs_clarification';
      readonly reason: 'which_category';
      readonly categoryIds: readonly string[];
      readonly range: { readonly from: string; readonly to: string };
      readonly assumedRange: boolean;
    }
  | { readonly status: 'unsupported' };
