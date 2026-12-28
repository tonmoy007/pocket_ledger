import { z } from 'zod';

import { CATEGORY_SOURCES } from '@/domain/lines/detector';
import { ITEM_KINDS } from '@/domain/lines/item-kinds';
import { MAX_AMOUNT_MINOR, formatAmountForInput, parseAmountToMinor, sumMinor, toAsciiDigits } from '@/domain/money/money';

import type { ReceiptLine } from './transaction';

/** The items of an entry typed by hand (D-271 to D-273). */
export const MAX_ENTRY_ITEMS = 100;
export const ENTRY_ITEM_NAME_MAX = 120;

export const entryItemSchema = z
  .object({
    name: z.string().trim().min(1).max(ENTRY_ITEM_NAME_MAX),
    quantity: z.number().positive().max(100_000).nullable(),
    /** What was paid for the line, all of its quantity. */
    totalMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    /** Null counts under the entry's own category, and follows it. */
    categoryId: z.string().min(1).max(64).nullable(),
    itemKind: z.enum(ITEM_KINDS).nullable(),
    categorySource: z.enum(CATEGORY_SOURCES).nullable(),
  })
  .strict();

export const entryItemsSchema = z
  .array(entryItemSchema)
  .max(MAX_ENTRY_ITEMS)
  .refine((items) => sumMinor(items.map((item) => item.totalMinor)) <= MAX_AMOUNT_MINOR, 'The items come to too much');

export type EntryItemInput = z.infer<typeof entryItemSchema>;

/** One item in the form. It only gets there with a name and an amount. */
export interface EntryItem extends EntryItemInput {
  readonly id: string;
}

/** An item while it is being typed. */
export interface EntryItemDraft {
  readonly name: string;
  readonly quantity: string;
  readonly amount: string;
}

const amountText = (minor: number) => formatAmountForInput(minor).replace(/\.00$/, '');

export const EMPTY_ITEM_DRAFT: EntryItemDraft = { name: '', quantity: '', amount: '' };

export type ItemDraftProblem = 'name' | 'quantity' | 'amount';

export type ItemDraftValues = Pick<EntryItemInput, 'name' | 'quantity' | 'totalMinor'>;

/** Reads a draft; the problems name the fields to fix. */
export function readItemDraft(draft: EntryItemDraft): { readonly values: ItemDraftValues | null; readonly problems: ReadonlySet<ItemDraftProblem> } {
  const problems = new Set<ItemDraftProblem>();
  const name = draft.name.replace(/\s+/g, ' ').trim();
  if (name.length === 0) problems.add('name');
  const quantityText = toAsciiDigits(draft.quantity).trim();
  const quantity = quantityText.length === 0 ? null : /^\d{1,5}(\.\d{1,4})?$/.test(quantityText) ? Number(quantityText) : Number.NaN;
  if (quantity !== null && !(quantity > 0)) problems.add('quantity');
  const totalMinor = parseAmountToMinor(draft.amount);
  if (totalMinor === null || totalMinor <= 0 || totalMinor > MAX_AMOUNT_MINOR) problems.add('amount');
  return { values: problems.size > 0 || totalMinor === null ? null : { name, quantity, totalMinor }, problems };
}

export function draftOfItem(item: ItemDraftValues): EntryItemDraft {
  return { name: item.name, quantity: item.quantity === null ? '' : String(item.quantity), amount: amountText(item.totalMinor) };
}

export function itemsSum(items: readonly Pick<EntryItemInput, 'totalMinor'>[]): number {
  return sumMinor(items.map((item) => item.totalMinor));
}

/**
 * The amount field after the items changed (D-272). It follows the items while it is empty or still
 * says what they came to; an amount the user typed stays as it is.
 */
export function amountAfterItems(amount: string, before: readonly EntryItem[], after: readonly EntryItem[]): string {
  const was = itemsSum(before);
  const follows = amount.trim().length === 0 || (was > 0 && parseAmountToMinor(amount) === was);
  if (!follows) return amount;
  const now = itemsSum(after);
  return now === 0 ? '' : amountText(now);
}

/** The category most of the money went to, or null when no item has one of its own. */
export function mainItemCategory(items: readonly Pick<EntryItem, 'categoryId' | 'totalMinor'>[]): string | null {
  const sums = new Map<string, number>();
  for (const { categoryId, totalMinor } of items) if (categoryId !== null) sums.set(categoryId, (sums.get(categoryId) ?? 0) + totalMinor);
  let best: string | null = null;
  for (const [categoryId, sum] of sums) if (best === null || sum > (sums.get(best) ?? 0)) best = categoryId;
  return best;
}

export function toItemInputs(items: readonly EntryItem[]): EntryItemInput[] {
  return items.map(({ name, quantity, totalMinor, categoryId, itemKind, categorySource }) => ({ name, quantity, totalMinor, categoryId, itemKind, categorySource }));
}

/** The items of a saved list, for the edit form. A line still to check has no category of its own yet. */
export function itemsFromLines(lines: readonly ReceiptLine[]): EntryItem[] {
  return lines.map((line) => ({
    id: line.id,
    name: line.name,
    quantity: line.quantity,
    totalMinor: line.totalMinor,
    categoryId: line.categoryBand === 'unsure' ? null : line.categoryId,
    itemKind: line.itemKind,
    categorySource: line.categorySource,
  }));
}

/** Whether two lists say the same, in the same order. How a category was found does not matter. */
export function sameItems(a: readonly EntryItemInput[], b: readonly EntryItemInput[]): boolean {
  return (
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index];
      return other !== undefined && item.name === other.name && item.quantity === other.quantity && item.totalMinor === other.totalMinor && item.categoryId === other.categoryId;
    })
  );
}
