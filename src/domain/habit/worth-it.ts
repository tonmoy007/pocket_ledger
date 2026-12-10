import type { SpendClass } from '@/domain/category/default-categories';
import type { LocalDate } from '@/domain/date/local-date';

/**
 * Worth it? (Thik chhilo?, SRS §23.5.5): one tap of hindsight on yesterday's spending. Pure.
 *
 * - Selection: up to three of yesterday's everyday purchases (not essential, the same reading of
 *   "discretionary" as Aaj Koto?, D-87), largest first, never the same shop twice in a row. Bill
 *   payments, Pocket Check entries and pasted cash-out fees are left out.
 * - Summary: after 8 tags in a category, "4 of 9 felt worth it", leading with what was worth it.
 *   There is never a taka total of "not worth it" spending.
 */
export const WORTH_IT_PER_DAY = 3;
export const WORTH_IT_SUMMARY_MIN = 8;

export interface WorthCandidate {
  readonly id: string;
  readonly amountMinor: number;
  readonly categoryId: string | null;
  readonly merchantKey: string | null;
  readonly spendClass: SpendClass | null;
  readonly source: string;
  readonly date: LocalDate;
  readonly createdAt: string;
  /** Already tagged: never asked again. */
  readonly tagged: boolean;
}

export function isAskable(candidate: WorthCandidate): boolean {
  return (
    !candidate.tagged &&
    candidate.spendClass !== 'essential' &&
    candidate.source !== 'recurring' &&
    candidate.source !== 'reconcile' &&
    candidate.categoryId !== 'cat_untracked'
  );
}

/** Largest first; a purchase from the same shop as the one just above it waits its turn. */
export function pickWorthIt(candidates: readonly WorthCandidate[]): WorthCandidate[] {
  const pool = candidates.filter(isAskable).sort((a, b) => b.amountMinor - a.amountMinor || a.createdAt.localeCompare(b.createdAt));
  const picked: WorthCandidate[] = [];
  const used = new Set<string>();
  while (picked.length < WORTH_IT_PER_DAY) {
    const previous = picked[picked.length - 1];
    const next = pool.find(
      (candidate) =>
        !used.has(candidate.id) && (previous === undefined || candidate.merchantKey === null || candidate.merchantKey !== previous.merchantKey),
    );
    if (next === undefined) break;
    picked.push(next);
    used.add(next.id);
  }
  return picked;
}

export interface CategoryWorth {
  readonly categoryId: string;
  readonly worth: number;
  readonly total: number;
}

/** Categories with at least 8 tags, the most worth-it share first. */
export function worthSummaries(tags: readonly { readonly categoryId: string | null; readonly worthIt: boolean }[]): CategoryWorth[] {
  const counts = new Map<string, { worth: number; total: number }>();
  for (const tag of tags) {
    if (tag.categoryId === null) continue;
    const entry = counts.get(tag.categoryId) ?? { worth: 0, total: 0 };
    counts.set(tag.categoryId, { worth: entry.worth + (tag.worthIt ? 1 : 0), total: entry.total + 1 });
  }
  return [...counts.entries()]
    .filter(([, value]) => value.total >= WORTH_IT_SUMMARY_MIN)
    .map(([categoryId, value]) => ({ categoryId, ...value }))
    .sort((a, b) => b.worth * a.total - a.worth * b.total || b.total - a.total || a.categoryId.localeCompare(b.categoryId));
}
