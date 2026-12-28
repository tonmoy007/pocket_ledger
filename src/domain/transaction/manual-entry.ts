import { z } from 'zod';

import type { Category } from '@/domain/category/category';
import { isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';

import { entryItemsSchema } from './entry-items';
import type { Sphere, TransactionType } from './transaction';

export const ENTRY_TEXT_LIMITS = { merchant: 120, description: 200, notes: 1000 } as const;

/** Suggested first; any category of the right type can be chosen instead. */
const SUGGESTED_CATEGORY: Readonly<Record<TransactionType, string>> = {
  expense: 'cat_food',
  income: 'cat_salary',
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === null || value.length === 0 ? null : value));

/** The fields of a manual entry; `manualEntryInputSchema` adds the checks across fields. */
export const manualEntryFieldsSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: z.enum(['income', 'expense']),
    amountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    categoryId: z.string().min(1).max(64),
    transactionDate: z.string().refine(isValidLocalDate, 'Not a calendar date'),
    merchant: optionalText(ENTRY_TEXT_LIMITS.merchant),
    description: optionalText(ENTRY_TEXT_LIMITS.description),
    notes: optionalText(ENTRY_TEXT_LIMITS.notes),
    /** Dokan / Ghor (SRS §23.5.13); household when left out. */
    sphere: z.enum(['household', 'business']).optional(),
    /** Set only by Paste-a-Message: the SHA-256 hex of the message's reference (SRS §23.5.12). */
    externalRefHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable()
      .optional(),
    /** The entry was filled from a pasted message; saved with `source = paste`. */
    pasted: z.boolean().optional(),
    /**
     * Bought on shop credit (Baki Khata, SRS §23.5.7): an expense today and a payable to the shop
     * named in `merchant` until it is settled. Expenses only.
     */
    shopCredit: z.boolean().optional(),
    /** The wallet that paid or got the money (D-262). Null is "Not set"; left out in an edit means unchanged. */
    moneyPlaceId: z.string().min(1).max(64).nullable().optional(),
    /** What was bought (D-271), expenses only. Empty takes the list off; left out in an edit means unchanged. */
    items: entryItemsSchema.optional(),
  })
  .strict();

export const manualEntryInputSchema = manualEntryFieldsSchema
  .refine((value) => value.shopCredit !== true || (value.type === 'expense' && value.merchant !== null), {
    message: 'Shop credit needs an expense and a shop name',
    path: ['merchant'],
  })
  .refine((value) => value.shopCredit !== true || value.moneyPlaceId == null, { message: 'Shop credit is not paid from a wallet yet', path: ['moneyPlaceId'] })
  .refine((value) => value.type === 'expense' || (value.items ?? []).length === 0, { message: 'Only an expense has items', path: ['items'] })
  .refine((value) => value.externalRefHash == null || value.pasted === true, { message: 'Only a pasted entry has a reference', path: ['externalRefHash'] });

export type ManualEntryInput = z.infer<typeof manualEntryInputSchema>;

/** What the user typed, as typed. */
export interface EntryForm {
  readonly type: TransactionType;
  readonly amount: string;
  readonly categoryId: string | null;
  readonly date: string;
  readonly merchant: string;
  readonly description: string;
  readonly notes: string;
  /** Dokan / Ghor; only shown in business mode (SRS §23.5.13). */
  readonly sphere?: Sphere;
  /** Paid from / Received in (D-262); null is "Not set". */
  readonly moneyPlaceId?: string | null;
}

export type EntryField = 'amount' | 'category' | 'date';
export type EntryProblem = 'required' | 'invalid';

export interface EntryEvaluation {
  readonly amountMinor: number | null;
  readonly errors: ReadonlyMap<EntryField, EntryProblem>;
  /** A later date is allowed: it counts in its own period. The form only points it out. */
  readonly futureDate: boolean;
  readonly canSave: boolean;
}

export function emptyEntryForm(today: LocalDate): EntryForm {
  return { type: 'expense', amount: '', categoryId: null, date: today, merchant: '', description: '', notes: '' };
}

export function categoriesFor(type: TransactionType, categories: readonly Category[]): Category[] {
  return categories.filter((category) => category.type === type || category.type === 'both');
}

export function suggestedCategory(type: TransactionType, categories: readonly Category[]): string | null {
  const fitting = categoriesFor(type, categories);
  return (fitting.find((category) => category.id === SUGGESTED_CATEGORY[type]) ?? fitting[0])?.id ?? null;
}

/** Changes the type and keeps the category only if it fits the new type. */
export function withType(form: EntryForm, type: TransactionType, categories: readonly Category[]): EntryForm {
  const fits = categoriesFor(type, categories).some((category) => category.id === form.categoryId);
  return { ...form, type, categoryId: fits ? form.categoryId : suggestedCategory(type, categories) };
}

/** Quick amounts offered under the amount field, in poisha. */
export const QUICK_AMOUNTS_MINOR = [5_000, 10_000, 50_000, 100_000] as const;

/** Editable text for an amount: "1250" or "1250.50", ASCII digits, no grouping. */
export function amountInputText(minor: number): string {
  return formatAmountForInput(minor).replace(/\.00$/, '');
}

/** Adds a quick amount to what was typed. Text that is not an amount counts as zero. Integer poisha only. */
export function addToAmount(text: string, addMinor: number): string {
  const current = text.trim().length === 0 ? 0 : parseAmountToMinor(text);
  const base = current === null || current < 0 ? 0 : current;
  return amountInputText(Math.min(MAX_AMOUNT_MINOR, base + addMinor));
}

export function isEntryDirty(form: EntryForm): boolean {
  return [form.amount, form.merchant, form.description, form.notes].some((value) => value.trim().length > 0);
}

export function evaluateEntry(form: EntryForm, today: LocalDate): EntryEvaluation {
  const errors = new Map<EntryField, EntryProblem>();

  let amountMinor: number | null = null;
  if (form.amount.trim().length === 0) {
    errors.set('amount', 'required');
  } else {
    const parsed = parseAmountToMinor(form.amount);
    if (parsed === null || parsed <= 0) errors.set('amount', 'invalid');
    else amountMinor = parsed;
  }

  if (form.categoryId === null) errors.set('category', 'required');

  const dateValid = isValidLocalDate(form.date);
  if (!dateValid) errors.set('date', 'invalid');

  return { amountMinor, errors, futureDate: dateValid && form.date > today, canSave: errors.size === 0 };
}

/** The service input for a form that can be saved; null otherwise. */
export function toManualEntryInput(form: EntryForm, evaluation: EntryEvaluation, id: string): ManualEntryInput | null {
  if (!evaluation.canSave || evaluation.amountMinor === null || form.categoryId === null) return null;
  const text = (value: string) => (value.trim().length === 0 ? null : value.trim());
  return {
    id,
    type: form.type,
    amountMinor: evaluation.amountMinor,
    categoryId: form.categoryId,
    transactionDate: form.date,
    merchant: text(form.merchant),
    description: text(form.description),
    notes: text(form.notes),
    ...(form.sphere === undefined ? {} : { sphere: form.sphere }),
  };
}
