
import { categoryRows, type ExpenseRow } from '@/domain/insights/spending-memory';
import type { Working } from '@/domain/insights/working';
import type { DateRange } from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';

import type { AskSpec } from './ask-spec';

/** A figure an answer states, with the entries it was read from (one tap away, SRS §9.2). */
export interface AnswerFigure {
  readonly totalMinor: number;
  readonly count: number;
  readonly working: Working;
}

export type AskResult =
  | { readonly kind: 'total'; readonly figure: AnswerFigure }
  | { readonly kind: 'largest'; readonly items: readonly TransactionListItem[]; readonly working: Working }
  | { readonly kind: 'compare'; readonly current: AnswerFigure; readonly previous: AnswerFigure; readonly changePercent: number | null }
  | {
      readonly kind: 'increase';
      /** Null when no category went up. */
      readonly categoryId: string | null;
      readonly currentMinor: number;
      readonly previousMinor: number;
      readonly working: Working | null;
    };

export type AskAnswer =
  | { readonly status: 'answer'; readonly spec: AskSpec; readonly assumedRange: boolean; readonly result: AskResult }
  | { readonly status: 'needs_clarification'; readonly categoryIds: readonly string[]; readonly range: DateRange; readonly assumedRange: boolean }
  | { readonly status: 'unsupported' };

export function expenseWorking(range: DateRange, extra: Partial<Pick<Working, 'categoryIds' | 'merchantKey' | 'transactionIds'>> = {}): Working {
  return { type: 'expense', from: range.from, to: range.to, categoryIds: null, merchantKey: null, transactionIds: null, ...extra };
}

/** The working of a total-style question. */
export function totalWorking(spec: AskSpec): Working | null {
  switch (spec.intent) {
    case 'total_spending':
      return expenseWorking(spec.range);
    case 'category_spending':
      return expenseWorking(spec.range, { categoryIds: [spec.categoryId] });
    case 'merchant_spending':
      return expenseWorking(spec.range, { merchantKey: spec.merchantKey });
    case 'total_income':
      return { ...expenseWorking(spec.range), type: 'income' };
    default:
      return null;
  }
}

/** The category with the largest rise from `previous` to `range`, by integer poisha. */
export function largestIncrease(rows: readonly ExpenseRow[], range: DateRange, previous: DateRange): Omit<Extract<AskResult, { kind: 'increase' }>, 'kind' | 'working'> {
  const now = new Map<string, number>();
  const before = new Map<string, number>();
  for (const row of categoryRows(rows)) {
    if (row.categoryId === null) continue;
    if (row.date >= range.from && row.date <= range.to) now.set(row.categoryId, (now.get(row.categoryId) ?? 0) + row.amountMinor);
    else if (row.date >= previous.from && row.date <= previous.to) before.set(row.categoryId, (before.get(row.categoryId) ?? 0) + row.amountMinor);
  }
  let best: { categoryId: string; currentMinor: number; previousMinor: number } | null = null;
  for (const [categoryId, currentMinor] of now) {
    const previousMinor = before.get(categoryId) ?? 0;
    const rise = currentMinor - previousMinor;
    if (rise <= 0) continue;
    if (best === null || rise > best.currentMinor - best.previousMinor || (rise === best.currentMinor - best.previousMinor && categoryId < best.categoryId)) {
      best = { categoryId, currentMinor, previousMinor };
    }
  }
  return best ?? { categoryId: null, currentMinor: 0, previousMinor: 0 };
}

