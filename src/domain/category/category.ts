import { z } from 'zod';

import { DEFAULT_CATEGORIES, type CategoryType, type SpendClass } from './default-categories';
import { CATEGORY_COLORS, CATEGORY_ICONS } from './category-style';

/** The three kinds of spending (D-52), in the order the editor shows them. */
export const SPEND_CLASSES = ['essential', 'neutral', 'discretionary'] as const satisfies readonly SpendClass[];

export interface Category {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly color: string;
  readonly type: CategoryType;
  readonly isDefault: boolean;
  /** Pinned categories are always offered first when picking. */
  readonly pinned: boolean;
}

/** A category as the management screen shows it, hidden ones included. */
export interface ManagedCategory extends Category {
  readonly hidden: boolean;
  /** Live (not deleted) transactions filed under it. */
  readonly transactionCount: number;
  /** Optimistic-concurrency token for edits. */
  readonly updatedAt: string;
  /** Essential, discretionary or neutral (D-52). */
  readonly spendClass: SpendClass;
}

export const CATEGORY_NAME_MAX = 40;

const categoryTypeSchema = z.enum(['income', 'expense', 'both']);

/** A name as stored: width-folded, spaces collapsed and trimmed. */
export function normalizeCategoryName(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

const nameSchema = z.string().transform(normalizeCategoryName).pipe(z.string().min(1).max(CATEGORY_NAME_MAX));

const iconSchema = z.string().refine((value) => (CATEGORY_ICONS as readonly string[]).includes(value), 'Unknown icon');
const colorSchema = z.string().refine((value) => (CATEGORY_COLORS as readonly string[]).includes(value), 'Unknown colour');

export const newCategoryInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: nameSchema,
    icon: iconSchema,
    color: colorSchema,
    type: categoryTypeSchema,
    /** The parent group to start in (D-103); Other or Earnings when absent. */
    groupId: z.string().min(1).max(64).nullable().optional(),
  })
  .strict();

export type NewCategoryInput = z.input<typeof newCategoryInputSchema>;

export const categoryEditInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: nameSchema,
    // Defaults keep their seeded icon unless the user picks one from the set.
    icon: z.string().min(1).max(64),
    color: z.string().min(1).max(16),
    type: categoryTypeSchema,
    expectedUpdatedAt: z.string().min(1).max(40),
  })
  .strict();

export type CategoryEditInput = z.input<typeof categoryEditInputSchema>;

/** Stored state of one category, as written to the action log. */
export const categorySnapshotSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    icon: z.string().min(1),
    color: z.string().min(1),
    type: categoryTypeSchema,
    isDefault: z.boolean(),
    pinned: z.boolean(),
    updatedAt: z.string().min(1),
    deletedAt: z.string().min(1).nullable(),
  })
  .strict();

export type CategorySnapshot = z.infer<typeof categorySnapshotSchema>;

/** What a hide, merge or edit left behind, as written to the action log's `next`. */
export const categoryActionResultSchema = z
  .object({
    category: categorySnapshotSchema,
    /** Set for a merge: where the transactions went and which ones moved. */
    mergedInto: z.string().min(1).optional(),
    movedTransactionIds: z.array(z.string().min(1)).optional(),
    /** Receipt lines that moved with them (D-270). */
    movedLineIds: z.array(z.string().min(1)).optional(),
  })
  .strict();

export type CategoryActionResult = z.infer<typeof categoryActionResultSchema>;

/** Key for comparing names: case, width and spacing do not make two names different. */
export function categoryNameKey(name: string): string {
  return normalizeCategoryName(name).toLocaleLowerCase('en');
}

const DEFAULT_NAMES: ReadonlyMap<string, string> = new Map(DEFAULT_CATEGORIES.map((category) => [category.id, category.name]));

/**
 * True while a default category still has its seeded English name, so the UI shows the
 * translated label. Once the user renames it, their name is shown in every language.
 */
export function usesDefaultLabel(category: { readonly id: string; readonly name: string; readonly isDefault: boolean }): boolean {
  return category.isDefault && DEFAULT_NAMES.get(category.id) === category.name;
}

/** A category of `type` can hold transactions of `transactionType`. */
export function fitsType(type: CategoryType, transactionType: 'income' | 'expense'): boolean {
  return type === 'both' || type === transactionType;
}

/** Transactions of `from` can all move into `to` only when `to` accepts every type `from` does. */
export function canMergeInto(from: CategoryType, to: CategoryType): boolean {
  return to === 'both' || to === from;
}
