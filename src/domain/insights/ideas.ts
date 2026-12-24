import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { addDays, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { ItemKind } from '@/domain/lines/item-kinds';
import { roundUpToStep } from '@/domain/limits/limits';
import { medianInt } from '@/domain/recurring/stats';
import type { DateRange } from '@/domain/transaction/transaction-query';

import { SPENDING_MEMORY_METHOD, type CategoryFacts, type ExpenseRow } from './spending-memory';

/**
 * The category ideas of Spending Memory (D-111), method version 1: plain rules over confirmed
 * records, never a model. Ideas 1 to 4 here; 5 and 6 come with Bazaar Memory (H4), 7 with the
 * weekly story (H2). At most three cards; "Not now" hides one for 30 days. Essentials get no idea
 * (SRS §23.2): a group holding an essential category counts as essential. Figures read from receipt
 * lines (ideas 3 and 4) are labelled "inside your receipts" and never feed a total (D-110).
 */
export const IDEAS_METHOD = 'ideas_v1';
export const MAX_IDEAS = 3;
export const IDEA_SNOOZE_DAYS = 30;

/** Idea 1: a group's month so far at least 15% and ৳500 above its usual by this day. */
export const PACE_ABOVE_PERCENT = 15;
export const PACE_MIN_MINOR = 50_000;
/** Idea 2: a category usual of at least ৳1,000 a month over three full months, with no limit. */
export const BUDGET_MIN_MINOR = 100_000;
/** Idea 3: at least ৳500 of other categories inside one category's entries in 30 days. */
export const HIDDEN_DAYS = 30;
export const HIDDEN_MIN_MINOR = 50_000;
/** Idea 4: a treat kind at least 30% and ৳300 above its usual by this day, in two earlier months. */
export const KIND_ABOVE_PERCENT = 30;
export const KIND_MIN_MINOR = 30_000;
/** Item kinds a "kind growing" idea may name: treats only, never staples or medicine. */
export const TREAT_KINDS: readonly ItemKind[] = ['snacks', 'drinks', 'sugar_sweets', 'cosmetics', 'prepared_food'];

export type IdeaType = 'pace' | 'budget' | 'hidden' | 'kind';

export type Idea =
  | {
      readonly type: 'pace';
      readonly groupId: string;
      readonly day: number;
      readonly currentMinor: number;
      readonly usualMinor: number;
      readonly range: DateRange;
      readonly monthsOfHistory: number;
    }
  | {
      readonly type: 'budget';
      readonly categoryId: string;
      readonly usualMinor: number;
      readonly suggestedMinor: number;
      readonly range: DateRange;
    }
  | {
      readonly type: 'hidden';
      /** The entries' category. */
      readonly categoryId: string;
      /** The other categories found inside, largest first. */
      readonly insideCategoryIds: readonly string[];
      readonly insideMinor: number;
      /** The receipt with the most inside it, and its entry, for "Split". */
      readonly receiptId: string;
      readonly entryId: string;
      /** Every entry with lines of another category inside, newest first, at most 20. */
      readonly entryIds: readonly string[];
      readonly range: DateRange;
    }
  | {
      readonly type: 'kind';
      readonly kind: ItemKind;
      readonly currentMinor: number;
      readonly usualMinor: number;
      /** This month's entries holding lines of the kind, newest first, at most 20. */
      readonly entryIds: readonly string[];
      readonly range: DateRange;
    };

/** A receipt line inside a live, unsplit expense entry. */
export interface ReceiptLineRow {
  readonly receiptId: string;
  readonly entryId: string;
  readonly entryDate: LocalDate;
  readonly entryCategoryId: string | null;
  readonly lineCategoryId: string | null;
  readonly itemKind: ItemKind | null;
  readonly totalMinor: number;
}

export interface IdeasInput {
  /** The ledger's currency; the ৳ thresholds above are scaled to it (D-206). */
  readonly currency: CurrencyCode;
  readonly today: LocalDate;
  readonly expenses: readonly ExpenseRow[];
  readonly firstExpenseDate: LocalDate | null;
  readonly categories: ReadonlyMap<string, CategoryFacts>;
  /** Ids of categories and groups that already have a live limit. */
  readonly limitedCategoryIds: ReadonlySet<string>;
  readonly limitedGroupIds: ReadonlySet<string>;
  readonly receiptLines: readonly ReceiptLineRow[];
}

function parts(date: LocalDate): { year: number; month: number; day: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
}

function monthStart(year: number, month: number): LocalDate {
  const date = makeLocalDate(year, month, 1);
  if (date === null) throw new RangeError('Not a month');
  return date;
}

/** The month `back` months before the one holding `today` (0 = this month). */
export function monthBack(today: LocalDate, back: number): DateRange {
  const { year, month } = parts(today);
  const index = year * 12 + (month - 1) - back;
  const from = monthStart(Math.floor(index / 12), (index % 12) + 1);
  const nextIndex = index + 1;
  const to = addDays(monthStart(Math.floor(nextIndex / 12), (nextIndex % 12) + 1), -1);
  return { from, to };
}

/** Up to 20 distinct entry ids of the lines, newest entry first. */
function entryIdsOf(lines: readonly ReceiptLineRow[]): string[] {
  const sorted = [...lines].sort((a, b) => b.entryDate.localeCompare(a.entryDate) || a.entryId.localeCompare(b.entryId));
  return [...new Set(sorted.map((line) => line.entryId))].slice(0, 20);
}

/** Days 1 to `day` of a month, cut at its last day. */
function firstDays(month: DateRange, day: number): DateRange {
  const to = addDays(month.from, day - 1);
  return { from: month.from, to: to > month.to ? month.to : to };
}

function sumWhere<T extends { readonly totalMinor?: number; readonly amountMinor?: number }>(rows: readonly T[], keep: (row: T) => boolean): number {
  let total = 0;
  for (const row of rows) if (keep(row)) total += row.amountMinor ?? row.totalMinor ?? 0;
  if (!Number.isSafeInteger(total)) throw new RangeError('Total is outside the safe integer range');
  return total;
}

function inRange(date: LocalDate, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

/** Groups holding at least one essential category: they get numbers, never ideas. */
export function essentialGroups(categories: ReadonlyMap<string, CategoryFacts>): Set<string> {
  const groups = new Set<string>();
  for (const facts of categories.values()) if (facts.spendClass === 'essential' && facts.groupId !== null) groups.add(facts.groupId);
  return groups;
}

/** Full earlier months with history, newest first, at most `max`. */
function earlierMonths(today: LocalDate, first: LocalDate | null, max: number): DateRange[] {
  const months: DateRange[] = [];
  for (let back = 1; back <= max; back += 1) {
    const month = monthBack(today, back);
    if (first === null || first > month.from) break;
    months.push(month);
  }
  return months;
}

export function paceIdeas(input: IdeasInput): Idea[] {
  const day = parts(input.today).day;
  const months = earlierMonths(input.today, input.firstExpenseDate, 3);
  if (months.length < 2) return [];
  const essential = essentialGroups(input.categories);
  const current = monthBack(input.today, 0);
  const groupOf = (row: ExpenseRow) => (row.categoryId === null ? null : input.categories.get(row.categoryId)?.groupId ?? null);
  const groups = new Set(input.expenses.map(groupOf).filter((id): id is string => id !== null && !essential.has(id)));
  const found: Idea[] = [];
  for (const groupId of groups) {
    const inGroup = (row: ExpenseRow) => groupOf(row) === groupId;
    const currentMinor = sumWhere(input.expenses, (row) => inGroup(row) && inRange(row.date, { from: current.from, to: input.today }));
    const usualMinor = medianInt(months.map((month) => sumWhere(input.expenses, (row) => inGroup(row) && inRange(row.date, firstDays(month, day)))));
    if (usualMinor <= 0) continue;
    if (currentMinor * 100 < usualMinor * (100 + PACE_ABOVE_PERCENT) || currentMinor - usualMinor < scaleStep(PACE_MIN_MINOR, input.currency)) continue;
    found.push({
      type: 'pace',
      groupId,
      day,
      currentMinor,
      usualMinor,
      range: { from: months[months.length - 1]?.from ?? current.from, to: input.today },
      monthsOfHistory: months.length,
    });
  }
  return found.sort((a, b) => ideaWeight(b) - ideaWeight(a));
}

export function budgetIdeas(input: IdeasInput): Idea[] {
  const months = earlierMonths(input.today, input.firstExpenseDate, 3);
  if (months.length < 3) return [];
  const ids = new Set(input.expenses.map((row) => row.categoryId).filter((id): id is string => id !== null));
  const found: Idea[] = [];
  for (const categoryId of ids) {
    const facts = input.categories.get(categoryId);
    if (facts === undefined || facts.spendClass === 'essential' || categoryId === 'cat_untracked') continue;
    if (input.limitedCategoryIds.has(categoryId) || (facts.groupId !== null && input.limitedGroupIds.has(facts.groupId))) continue;
    const usualMinor = medianInt(months.map((month) => sumWhere(input.expenses, (row) => row.categoryId === categoryId && inRange(row.date, month))));
    if (usualMinor < scaleStep(BUDGET_MIN_MINOR, input.currency)) continue;
    found.push({
      type: 'budget',
      categoryId,
      usualMinor,
      suggestedMinor: roundUpToStep(usualMinor, input.currency),
      range: { from: months[months.length - 1]?.from ?? input.today, to: months[0]?.to ?? input.today },
    });
  }
  return found.sort((a, b) => ideaWeight(b) - ideaWeight(a));
}

export function hiddenIdeas(input: IdeasInput): Idea[] {
  const range: DateRange = { from: addDays(input.today, -(HIDDEN_DAYS - 1)), to: input.today };
  const byCategory = new Map<string, { inside: Map<string, number>; byReceipt: Map<string, { entryId: string; minor: number }>; lines: ReceiptLineRow[] }>();
  for (const line of input.receiptLines) {
    if (!inRange(line.entryDate, range) || line.entryCategoryId === null || line.lineCategoryId === null) continue;
    if (line.lineCategoryId === line.entryCategoryId) continue;
    const entry = byCategory.get(line.entryCategoryId) ?? { inside: new Map<string, number>(), byReceipt: new Map<string, { entryId: string; minor: number }>(), lines: [] as ReceiptLineRow[] };
    entry.lines.push(line);
    entry.inside.set(line.lineCategoryId, (entry.inside.get(line.lineCategoryId) ?? 0) + line.totalMinor);
    const receipt = entry.byReceipt.get(line.receiptId) ?? { entryId: line.entryId, minor: 0 };
    entry.byReceipt.set(line.receiptId, { entryId: receipt.entryId, minor: receipt.minor + line.totalMinor });
    byCategory.set(line.entryCategoryId, entry);
  }
  const found: Idea[] = [];
  for (const [categoryId, entry] of byCategory) {
    const insideMinor = [...entry.inside.values()].reduce((total, value) => total + value, 0);
    if (insideMinor < scaleStep(HIDDEN_MIN_MINOR, input.currency)) continue;
    const top = [...entry.byReceipt.entries()].sort((a, b) => b[1].minor - a[1].minor || a[0].localeCompare(b[0]))[0];
    if (top === undefined) continue;
    found.push({
      type: 'hidden',
      categoryId,
      insideCategoryIds: [...entry.inside.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id).slice(0, 2),
      insideMinor,
      receiptId: top[0],
      entryId: top[1].entryId,
      entryIds: entryIdsOf(entry.lines),
      range,
    });
  }
  return found.sort((a, b) => ideaWeight(b) - ideaWeight(a));
}

export function kindIdeas(input: IdeasInput): Idea[] {
  const day = parts(input.today).day;
  const firstLine = input.receiptLines.reduce<LocalDate | null>((first, line) => (first === null || line.entryDate < first ? line.entryDate : first), null);
  const months = earlierMonths(input.today, firstLine, 2);
  if (months.length < 2) return [];
  const current: DateRange = { from: monthBack(input.today, 0).from, to: input.today };
  const found: Idea[] = [];
  for (const kind of TREAT_KINDS) {
    const ofKind = (line: ReceiptLineRow) => line.itemKind === kind;
    const currentMinor = sumWhere(input.receiptLines, (line) => ofKind(line) && inRange(line.entryDate, current));
    const usualMinor = medianInt(months.map((month) => sumWhere(input.receiptLines, (line) => ofKind(line) && inRange(line.entryDate, firstDays(month, day)))));
    if (usualMinor <= 0) continue;
    if (currentMinor * 100 < usualMinor * (100 + KIND_ABOVE_PERCENT) || currentMinor - usualMinor < scaleStep(KIND_MIN_MINOR, input.currency)) continue;
    const entryIds = entryIdsOf(input.receiptLines.filter((line) => ofKind(line) && inRange(line.entryDate, current)));
    found.push({ type: 'kind', kind, currentMinor, usualMinor, entryIds, range: { from: months[months.length - 1]?.from ?? current.from, to: input.today } });
  }
  return found.sort((a, b) => ideaWeight(b) - ideaWeight(a));
}

/** How much an idea is about, for ordering within its type. */
export function ideaWeight(idea: Idea): number {
  switch (idea.type) {
    case 'pace':
    case 'kind':
      return idea.currentMinor - idea.usualMinor;
    case 'budget':
      return idea.usualMinor;
    case 'hidden':
      return idea.insideMinor;
    default: {
      const never: never = idea;
      return never;
    }
  }
}

/** One key per idea target; "Not now" stores it with the date (IDEA_SNOOZE_DAYS). */
export function ideaKey(idea: Idea): string {
  switch (idea.type) {
    case 'pace':
      return `idea:pace:${idea.groupId}`;
    case 'budget':
      return `idea:budget:${idea.categoryId}`;
    case 'hidden':
      return `idea:hidden:${idea.categoryId}`;
    case 'kind':
      return `idea:kind:${idea.kind}`;
    default: {
      const never: never = idea;
      return never;
    }
  }
}

/** Every idea that applies, best of each type first; the card orderer picks the three shown. */
export function findIdeas(input: IdeasInput): Idea[] {
  return [...paceIdeas(input), ...hiddenIdeas(input), ...kindIdeas(input), ...budgetIdeas(input)];
}

export const IDEA_EVIDENCE_METHOD = `${SPENDING_MEMORY_METHOD}+${IDEAS_METHOD}`;
