import { addDays, type LocalDate } from '@/domain/date/local-date';
import { parseAmountToMinor } from '@/domain/money/money';

import { readItemDraft, type FormEvaluation, type ItemDraft, type ItemValues, type ReviewForm } from './review-form';
import { DEFAULT_TOLERANCE_MINOR } from './reconcile';

/**
 * Helpers that make the review quicker without deciding anything for the user: which lines
 * deserve a look, whether the receipt is ready to save as read, and which one-tap fixes could
 * explain a mismatch. A fix is only ever applied when the user taps it (SRS §8.3).
 */

/** Lines the user should look at: marked by the reader, or missing a name or an amount. */
export function itemsNeedingAttention(form: ReviewForm, evaluation: FormEvaluation): ItemDraft[] {
  return form.items.filter((item) => item.needsReview || evaluation.invalidItemIds.has(item.id));
}

export interface ReadyCheck {
  /** True when nothing needs a look: the numbers add up, every line reads cleanly, shop and date were read. */
  readonly ready: boolean;
  readonly attention: number;
}

export function readyToSave(
  form: ReviewForm,
  evaluation: FormEvaluation,
  context: { readonly dateWasRead: boolean; readonly totalNeedsReview?: boolean },
): ReadyCheck {
  const attention = itemsNeedingAttention(form, evaluation).length;
  const ready =
    evaluation.canSave &&
    evaluation.reconcile.status === 'matched' &&
    attention === 0 &&
    form.merchant.trim().length > 0 &&
    context.dateWasRead &&
    context.totalNeedsReview !== true;
  return { ready, attention };
}

export type QuickFix =
  /** A line whose amount equals the surplus: probably read twice. */
  | { readonly kind: 'remove_line'; readonly itemId: string; readonly amountMinor: number; readonly repeated: boolean }
  /** The shortfall as a new line the user names. */
  | { readonly kind: 'add_line'; readonly amountMinor: number }
  /** A line whose quantity × unit price would close the gap exactly. */
  | { readonly kind: 'use_product'; readonly itemId: string; readonly fromMinor: number; readonly toMinor: number };

const MAX_FIXES = 3;

function productMinor(item: ItemValues): number | null {
  if (item.quantity === null || item.unitPriceMinor === null) return null;
  // Quantity has at most four decimals, so work in ten-thousandths to stay in integers.
  const scaled = Math.round(item.quantity * 10_000);
  return Math.round((scaled * item.unitPriceMinor) / 10_000);
}

/**
 * Quantity × unit price of the line being edited, when it differs from the line total typed there.
 * Offered only after the user changed the quantity or the price, and used only when they tap it.
 */
export function newLineTotal(initial: ItemDraft, draft: ItemDraft): number | null {
  if (draft.quantity === initial.quantity && draft.unitPrice === initial.unitPrice) return null;
  // The total may still be empty or half typed, so it is not part of the check.
  const values = readItemDraft({ ...draft, name: 'x', total: '0' });
  const product = values === null ? null : productMinor(values);
  return product === null || product === parseAmountToMinor(draft.total) ? null : product;
}

/**
 * One-tap fixes that would make the items add up to the printed subtotal. Each one closes the
 * whole gap on its own, within the tolerance. Nothing is offered when the items already match,
 * when there is no subtotal to compare with, or when no single change explains the gap.
 */
export function suggestFixes(evaluation: FormEvaluation, toleranceMinor: number = DEFAULT_TOLERANCE_MINOR): QuickFix[] {
  const check = evaluation.reconcile.items;
  if (check.status !== 'mismatch' || evaluation.subtotalMinor === null) return [];
  const gap = check.differenceMinor; // items sum − subtotal
  const closes = (change: number) => Math.abs(gap + change) <= toleranceMinor;
  const fixes: QuickFix[] = [];

  evaluation.items.forEach((item, index) => {
    const product = productMinor(item);
    if (product !== null && product !== item.totalMinor && closes(product - item.totalMinor)) {
      fixes.push({ kind: 'use_product', itemId: item.id, fromMinor: item.totalMinor, toMinor: product });
    }
    if (gap > 0 && item.totalMinor > 0 && closes(-item.totalMinor)) {
      const previous = evaluation.items[index - 1];
      const repeated =
        previous !== undefined &&
        previous.totalMinor === item.totalMinor &&
        previous.name.trim().toLowerCase() === item.name.trim().toLowerCase();
      fixes.push({ kind: 'remove_line', itemId: item.id, amountMinor: item.totalMinor, repeated });
    }
  });

  // A line printed twice in a row is the likeliest culprit; show those first.
  fixes.sort((a, b) => Number(b.kind === 'remove_line' && b.repeated) - Number(a.kind === 'remove_line' && a.repeated));
  const result = fixes.slice(0, gap < 0 ? MAX_FIXES - 1 : MAX_FIXES);
  if (gap < 0) result.push({ kind: 'add_line', amountMinor: -gap });
  return result;
}

export interface DateOption {
  readonly date: LocalDate;
  readonly kind: 'receipt' | 'today' | 'yesterday';
}

/** Date chips for the review: the date read from the receipt (if any), today and yesterday, without repeats. */
export function dateOptions(receiptDate: LocalDate | null, today: LocalDate): DateOption[] {
  const yesterday = addDays(today, -1);
  const options: DateOption[] = [];
  if (receiptDate !== null && receiptDate !== today && receiptDate !== yesterday) options.push({ date: receiptDate, kind: 'receipt' });
  options.push({ date: today, kind: 'today' }, { date: yesterday, kind: 'yesterday' });
  return options;
}
