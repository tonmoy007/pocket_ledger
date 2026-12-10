import { MAX_ENTRIES_PER_RECEIPT } from './link-rules';

/** One line of the receipt being split. */
export interface SplitItem {
  readonly id: string;
  readonly totalMinor: number;
  /** The line's category, when it has one (session 6 fills these in); null lines are unsorted. */
  readonly categoryId: string | null;
}

/** The user's working state on the split screen (D-96). */
export interface SplitDraft {
  readonly receiptTotalMinor: number;
  /** The entry being split: it keeps its id and becomes the first part. */
  readonly entryCategoryId: string;
  /** Parts in screen order, by category; the first is always the entry's. */
  readonly partCategoryIds: readonly string[];
  /** Line id → the part (category) it counts in. */
  readonly assignment: Readonly<Record<string, string>>;
}

export interface SplitPart {
  readonly categoryId: string;
  readonly itemIds: readonly string[];
  readonly itemsMinor: number;
  /** VAT, discount, rounding and anything not read as a line (signed); only on the largest part. */
  readonly extraMinor: number;
  readonly amountMinor: number;
  /** True for the part that keeps the entry. */
  readonly keepsEntry: boolean;
}

export type SplitProblem = 'ONE_PART' | 'EMPTY_PART' | 'TOO_MANY_PARTS' | 'NOT_TOTAL';

/**
 * Starts a split from the lines' categories (D-96). Unsorted lines go to the entry's part;
 * parts follow in the order their first line appears.
 */
export function startSplit(items: readonly SplitItem[], receiptTotalMinor: number, entryCategoryId: string): SplitDraft {
  const order: string[] = [entryCategoryId];
  const assignment: Record<string, string> = {};
  for (const item of items) {
    const category = item.categoryId ?? entryCategoryId;
    assignment[item.id] = category;
    if (!order.includes(category)) order.push(category);
  }
  return { receiptTotalMinor, entryCategoryId, partCategoryIds: order, assignment };
}

/** Adds an empty part for a category (no-op when it exists). */
export function addPart(draft: SplitDraft, categoryId: string): SplitDraft {
  if (draft.partCategoryIds.includes(categoryId)) return draft;
  return { ...draft, partCategoryIds: [...draft.partCategoryIds, categoryId] };
}

/** Moves a line to the next part in screen order (the tap on the split screen). */
export function moveToNextPart(draft: SplitDraft, itemId: string): SplitDraft {
  const current = draft.assignment[itemId];
  if (current === undefined || draft.partCategoryIds.length < 2) return draft;
  const index = draft.partCategoryIds.indexOf(current);
  const next = draft.partCategoryIds[(index + 1) % draft.partCategoryIds.length] ?? current;
  return { ...draft, assignment: { ...draft.assignment, [itemId]: next } };
}

/** Moves a line to a given part. */
export function moveToPart(draft: SplitDraft, itemId: string, categoryId: string): SplitDraft {
  if (draft.assignment[itemId] === undefined || !draft.partCategoryIds.includes(categoryId)) return draft;
  return { ...draft, assignment: { ...draft.assignment, [itemId]: categoryId } };
}

/**
 * The parts as amounts. The lines are summed per part; whatever the lines do not explain (VAT,
 * discount, rounding, unread lines) goes to the part with the largest line sum, so the parts
 * always add up to the receipt total exactly. Empty parts other than the entry's are dropped.
 */
export function splitParts(draft: SplitDraft, items: readonly SplitItem[]): SplitPart[] {
  const sums = new Map<string, { ids: string[]; minor: number }>();
  for (const category of draft.partCategoryIds) sums.set(category, { ids: [], minor: 0 });
  for (const item of items) {
    const category = draft.assignment[item.id] ?? draft.entryCategoryId;
    const part = sums.get(category) ?? sums.get(draft.entryCategoryId);
    if (!part) continue;
    part.ids.push(item.id);
    part.minor += item.totalMinor;
  }
  const kept = draft.partCategoryIds.filter((category, index) => index === 0 || (sums.get(category)?.ids.length ?? 0) > 0);
  const itemsTotal = kept.reduce((total, category) => total + (sums.get(category)?.minor ?? 0), 0);
  const extra = draft.receiptTotalMinor - itemsTotal;
  let largest = kept[0] ?? draft.entryCategoryId;
  for (const category of kept) {
    if ((sums.get(category)?.minor ?? 0) > (sums.get(largest)?.minor ?? 0)) largest = category;
  }
  return kept.map((categoryId) => {
    const part = sums.get(categoryId) ?? { ids: [], minor: 0 };
    const extraMinor = categoryId === largest ? extra : 0;
    return {
      categoryId,
      itemIds: part.ids,
      itemsMinor: part.minor,
      extraMinor,
      amountMinor: part.minor + extraMinor,
      keepsEntry: categoryId === draft.entryCategoryId,
    };
  });
}

/** Null when the parts can be saved: two to ten parts, each above zero, adding up to the total. */
export function checkSplit(parts: readonly SplitPart[], receiptTotalMinor: number): SplitProblem | null {
  if (parts.length < 2) return 'ONE_PART';
  if (parts.length > MAX_ENTRIES_PER_RECEIPT) return 'TOO_MANY_PARTS';
  if (parts.some((part) => part.amountMinor <= 0)) return 'EMPTY_PART';
  const sum = parts.reduce((total, part) => total + part.amountMinor, 0);
  return sum === receiptTotalMinor ? null : 'NOT_TOTAL';
}
