import { isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { formatAmountForInput, parseAmountToMinor, toAsciiDigits } from '@/domain/money/money';

import type { UnreadRowParts } from './parse-receipt';
import { reconcileReceipt, type ReconcileResult } from './reconcile';
import type { ParsedItem, ParsedReceipt } from './types';

/** One item line while it is being edited. Numbers stay as typed until they are checked. */
export interface ItemDraft {
  readonly id: string;
  readonly name: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly total: string;
  readonly needsReview: boolean;
  /** The line total was worked out as quantity × unit price, because the printed one could not be read. */
  readonly totalSuggested?: true;
  /** Printed on the line, for the total it was printed with: another total has no known discount (D-300). */
  readonly discount?: { readonly minor: number; readonly ofTotal: string };
}

/** The receipt as shown on the review screen. Nothing here is saved until the user confirms. */
export interface ReviewForm {
  readonly merchant: string;
  readonly date: string;
  readonly categoryId: string | null;
  readonly items: readonly ItemDraft[];
  readonly subtotal: string;
  readonly tax: string;
  readonly discount: string;
  readonly rounding: string;
  readonly total: string;
}

export interface ItemValues {
  readonly id: string;
  readonly name: string;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  readonly totalMinor: number;
  /** Printed on the line and not taken off `totalMinor` (D-300). */
  readonly discountMinor?: number;
}

export type FormField = 'date' | 'category' | 'subtotal' | 'tax' | 'discount' | 'rounding' | 'total';

export interface FormEvaluation {
  readonly items: readonly ItemValues[];
  readonly subtotalMinor: number | null;
  readonly taxMinor: number | null;
  readonly discountMinor: number | null;
  readonly roundingMinor: number | null;
  readonly totalMinor: number | null;
  readonly errors: ReadonlySet<FormField>;
  readonly invalidItemIds: ReadonlySet<string>;
  readonly reconcile: ReconcileResult;
  readonly canSave: boolean;
}

function amountText(minor: number | null): string {
  return minor === null ? '' : formatAmountForInput(minor);
}

function quantityText(quantity: number | null): string {
  return quantity === null ? '' : String(quantity);
}

export function draftFromItem(item: ParsedItem, id: string): ItemDraft {
  return {
    id,
    name: item.name,
    quantity: quantityText(item.quantity),
    unitPrice: amountText(item.unitPriceMinor),
    total: amountText(item.totalMinor),
    needsReview: item.needsReview,
    ...(item.totalSuggested ? { totalSuggested: true as const } : {}),
    ...(item.discountMinor === undefined ? {} : { discount: { minor: item.discountMinor, ofTotal: amountText(item.totalMinor) } }),
  };
}

export function emptyItemDraft(id: string): ItemDraft {
  return { id, name: '', quantity: '', unitPrice: '', total: '', needsReview: false };
}

/** A new line from a row that could not be read as an item, with the name and the numbers apart. */
export function draftFromUnread(parts: UnreadRowParts, id: string): ItemDraft {
  return {
    id,
    name: parts.name,
    quantity: quantityText(parts.quantity),
    unitPrice: amountText(parts.unitPriceMinor),
    total: amountText(parts.totalMinor),
    needsReview: false,
  };
}

export interface FormSeed {
  readonly today: LocalDate;
  readonly categoryId: string | null;
  readonly newId: () => string;
}

/** Fills the review form from what was read. A date that was not read defaults to today. */
export function formFromParsed(parsed: ParsedReceipt, seed: FormSeed): ReviewForm {
  return {
    merchant: parsed.merchant ?? '',
    date: parsed.receiptDate ?? seed.today,
    categoryId: seed.categoryId,
    items: parsed.items.map((item) => draftFromItem(item, seed.newId())),
    subtotal: amountText(parsed.subtotalMinor),
    tax: amountText(parsed.taxMinor),
    discount: amountText(parsed.discountMinor),
    rounding: amountText(parsed.roundingMinor),
    total: amountText(parsed.totalMinor),
  };
}

interface OptionalAmount {
  readonly value: number | null;
  readonly valid: boolean;
}

function readOptionalAmount(text: string, allowNegative: boolean): OptionalAmount {
  if (text.trim().length === 0) return { value: null, valid: true };
  const value = parseAmountToMinor(text);
  if (value === null || (!allowNegative && value < 0)) return { value: null, valid: false };
  return { value, valid: true };
}

function readQuantity(text: string): { value: number | null; valid: boolean } {
  const cleaned = toAsciiDigits(text).trim();
  if (cleaned.length === 0) return { value: null, valid: true };
  if (!/^\d{1,6}(\.\d{1,4})?$/.test(cleaned)) return { value: null, valid: false };
  const value = Number(cleaned);
  return value > 0 ? { value, valid: true } : { value: null, valid: false };
}

/** Reads one edited line. Null when the name or the line total is missing or not a number. */
export function readItemDraft(draft: ItemDraft): ItemValues | null {
  const name = draft.name.trim();
  const total = parseAmountToMinor(draft.total);
  const quantity = readQuantity(draft.quantity);
  const unitPrice = readOptionalAmount(draft.unitPrice, false);
  if (name.length === 0 || total === null || !quantity.valid || !unitPrice.valid) return null;
  return { id: draft.id, name, quantity: quantity.value, unitPriceMinor: unitPrice.value, totalMinor: total, ...(draft.discount?.ofTotal === draft.total ? { discountMinor: draft.discount.minor } : {}) };
}

/**
 * Checks the form and reconciles its numbers. Pure: it reports problems and never edits
 * a value, so the total stays exactly what was read or typed.
 */
export function evaluateForm(form: ReviewForm, today: LocalDate, toleranceMinor?: number): FormEvaluation {
  const errors = new Set<FormField>();
  const invalidItemIds = new Set<string>();

  const items: ItemValues[] = [];
  for (const draft of form.items) {
    const values = readItemDraft(draft);
    if (values) items.push(values);
    else invalidItemIds.add(draft.id);
  }

  const subtotal = readOptionalAmount(form.subtotal, false);
  const tax = readOptionalAmount(form.tax, false);
  const discount = readOptionalAmount(form.discount, false);
  const rounding = readOptionalAmount(form.rounding, true);
  const total = readOptionalAmount(form.total, false);
  if (!subtotal.valid) errors.add('subtotal');
  if (!tax.valid) errors.add('tax');
  if (!discount.valid) errors.add('discount');
  if (!rounding.valid) errors.add('rounding');
  if (!total.valid || total.value === null || total.value <= 0) errors.add('total');
  if (!isValidLocalDate(form.date) || form.date > today) errors.add('date');
  if (form.categoryId === null) errors.add('category');

  const totalMinor = errors.has('total') ? null : total.value;
  const reconcile = reconcileReceipt({
    itemTotalsMinor: items.map((item) => item.totalMinor),
    subtotalMinor: subtotal.value,
    taxMinor: tax.value,
    discountMinor: discount.value,
    roundingMinor: rounding.value,
    totalMinor,
  }, toleranceMinor);

  return {
    items,
    subtotalMinor: subtotal.value,
    taxMinor: tax.value,
    discountMinor: discount.value,
    roundingMinor: rounding.value,
    totalMinor,
    errors,
    invalidItemIds,
    reconcile,
    canSave: errors.size === 0 && invalidItemIds.size === 0,
  };
}
