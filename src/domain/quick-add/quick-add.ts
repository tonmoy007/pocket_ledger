import { z } from 'zod';

import { fitsType, type Category } from '@/domain/category/category';
import type { LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import { ENTRY_TEXT_LIMITS, type ManualEntryInput } from '@/domain/transaction/manual-entry';

export const QUICK_ADD_LIMIT = 8;
export const QUICK_ADD_NAME_MAX = 40;

const quickAddNameSchema = z
  .string()
  .transform((value) => value.normalize('NFKC').replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1).max(QUICK_ADD_NAME_MAX));

const optionalText = (max: number) =>
  z
    .string()
    .nullable()
    .transform((value) => {
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .pipe(z.string().max(max).nullable());

export const quickAddItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: quickAddNameSchema,
    type: z.enum(['expense', 'income']),
    categoryId: z.string().min(1).max(64),
    defaultAmountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    description: optionalText(ENTRY_TEXT_LIMITS.description),
    notes: optionalText(ENTRY_TEXT_LIMITS.notes),
    sphere: z.enum(['household', 'business']).optional(),
  })
  .strict();

export type QuickAddItem = z.infer<typeof quickAddItemSchema>;

export function quickAddNameKey(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The saved presets. Stored as one settings value; a bad value falls back to an empty list. */
export const quickAddItemsSchema = z
  .array(quickAddItemSchema)
  .max(QUICK_ADD_LIMIT)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Duplicate quick add id')
  .refine((items) => new Set(items.map((item) => quickAddNameKey(item.name))).size === items.length, 'Duplicate quick add name');

export interface QuickAddOffer {
  readonly item: QuickAddItem;
  readonly category: Category;
}

/** The live category for a preset, or null when it was removed or no longer fits the type. */
export function quickAddCategory(item: QuickAddItem, categories: readonly Category[]): Category | null {
  const category = categories.find((entry) => entry.id === item.categoryId);
  return category !== undefined && fitsType(category.type, item.type) ? category : null;
}

/** Presets that can be offered now: their live category exists and accepts the preset's type. */
export function offerableQuickAddItems(items: readonly QuickAddItem[], categories: readonly Category[]): QuickAddOffer[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return items.flatMap((item) => {
    const category = byId.get(item.categoryId);
    return category !== undefined && fitsType(category.type, item.type) ? [{ item, category }] : [];
  });
}

export function upsertQuickAddItem(items: readonly QuickAddItem[], item: QuickAddItem): QuickAddItem[] {
  return items.some((entry) => entry.id === item.id) ? items.map((entry) => (entry.id === item.id ? item : entry)) : [...items, item];
}

export function removeQuickAddItem(items: readonly QuickAddItem[], id: string): QuickAddItem[] {
  return items.filter((item) => item.id !== id);
}

/** The manual entry a preset makes with today's amount. Only the amount can differ from the preset. */
export function toQuickAddInput(item: QuickAddItem, amountMinor: number, transactionDate: LocalDate, id: string): ManualEntryInput {
  return {
    id,
    type: item.type,
    amountMinor,
    categoryId: item.categoryId,
    transactionDate,
    merchant: item.name,
    description: item.description,
    notes: item.notes,
    ...(item.sphere === undefined ? {} : { sphere: item.sphere }),
  };
}
