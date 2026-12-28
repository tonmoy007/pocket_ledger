import { z } from 'zod';

import { addDays, isValidLocalDate, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import { sumMinor } from '@/domain/money/money';

import { SPHERES, type Sphere, type TransactionListItem, type TransactionSource, type TransactionType } from './transaction';

export const PAGE_SIZE = 30;
export const MAX_PAGE_SIZE = 100;
export const MAX_SEARCH_LENGTH = 100;

export const PERIOD_PRESETS = ['all', 'last_7_days', 'this_month', 'last_month', 'this_year'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/** A preset, or `custom` for the dates in `TransactionFilter.customRange`. */
export type PeriodChoice = PeriodPreset | 'custom';

/** Sources the list can filter by (the ones a user can create today). */
export const FILTER_SOURCES = ['manual', 'voice', 'receipt', 'recurring', 'reconcile', 'paste'] as const satisfies readonly TransactionSource[];

/** Filters by "Not set" instead of one wallet. Ids are UUIDs, so it never names a real one. */
export const NO_WALLET = 'none';

/** What the user chose on the list screen. */
export interface TransactionFilter {
  readonly type: TransactionType | null;
  readonly categoryId: string | null;
  readonly period: PeriodChoice;
  /** The dates of a `custom` period, both ends included; null for presets. */
  readonly customRange: DateRange | null;
  readonly source: TransactionSource | null;
  readonly search: string;
  /** Ghor or Dokan; only offered in business mode (SRS §23.5.13). Missing means both. */
  readonly sphere?: Sphere | null;
  /** A wallet's id, or `NO_WALLET` for entries without one (D-265). Missing means all. */
  readonly moneyPlaceId?: string | null;
}

export const NO_FILTER: TransactionFilter = {
  type: null,
  categoryId: null,
  period: 'all',
  customRange: null,
  source: null,
  search: '',
};

export function isFiltered(filter: TransactionFilter): boolean {
  return (
    filter.type !== null ||
    filter.categoryId !== null ||
    filter.period !== 'all' ||
    filter.source !== null ||
    (filter.sphere ?? null) !== null ||
    (filter.moneyPlaceId ?? null) !== null ||
    normalizeSearch(filter.search) !== null
  );
}

/** A custom range with its ends in order (a reversed pick is swapped, not refused). */
export function customRangeFilter(filter: TransactionFilter, from: LocalDate, to: LocalDate): TransactionFilter {
  return { ...filter, period: 'custom', customRange: from <= to ? { from, to } : { from: to, to: from } };
}

export interface DateRange {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

function parts(date: LocalDate): { year: number; month: number } {
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) };
}

function monthRange(year: number, month: number): DateRange {
  const from = makeLocalDate(year, month, 1);
  const to = makeLocalDate(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1);
  if (from === null || to === null) throw new RangeError('Month outside the supported calendar years');
  return { from, to: addDays(to, -1) };
}

/** Calendar dates covered by a preset, both ends included. Whole months include their future days. */
export function periodRange(period: PeriodPreset, today: LocalDate): DateRange | null {
  const { year, month } = parts(today);
  switch (period) {
    case 'all':
      return null;
    case 'last_7_days':
      return { from: addDays(today, -6), to: today };
    case 'this_month':
      return monthRange(year, month);
    case 'last_month':
      return month === 1 ? monthRange(year - 1, 12) : monthRange(year, month - 1);
    case 'this_year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
    default: {
      const unknown: never = period;
      throw new RangeError(`Unknown period ${String(unknown)}`);
    }
  }
}

/** Trimmed, single-spaced, at most MAX_SEARCH_LENGTH characters; null when nothing is left. */
export function normalizeSearch(text: string): string | null {
  const cleaned = text.trim().replace(/\s+/g, ' ').slice(0, MAX_SEARCH_LENGTH).trim();
  return cleaned.length === 0 ? null : cleaned;
}

const localDate = z.string().refine(isValidLocalDate, 'Not a calendar date');

/** The query the repository runs. Every value reaches SQL as a parameter. */
export const transactionQuerySchema = z
  .object({
    type: z.enum(['income', 'expense']).nullable(),
    categoryId: z.string().min(1).max(64).nullable(),
    from: localDate.nullable(),
    to: localDate.nullable(),
    search: z.string().min(1).max(MAX_SEARCH_LENGTH).nullable(),
    source: z.enum(FILTER_SOURCES).nullable(),
    sphere: z.enum(SPHERES).nullable().optional(),
    moneyPlaceId: z.string().min(1).max(64).nullable().optional(),
  })
  .strict()
  .refine((query) => query.from === null || query.to === null || query.from <= query.to, {
    message: 'The range ends before it starts',
    path: ['to'],
  });

export type TransactionQuery = z.infer<typeof transactionQuerySchema>;

export const ALL_TRANSACTIONS: TransactionQuery = { type: null, categoryId: null, from: null, to: null, search: null, source: null };

/** The dates a filter covers: a preset's range, or the custom one (all dates when it is missing). */
export function filterRange(filter: TransactionFilter, today: LocalDate): DateRange | null {
  if (filter.period === 'custom') return filter.customRange;
  return periodRange(filter.period, today);
}

export function toQuery(filter: TransactionFilter, today: LocalDate): TransactionQuery {
  const range = filterRange(filter, today);
  return transactionQuerySchema.parse({
    type: filter.type,
    categoryId: filter.categoryId,
    from: range?.from ?? null,
    to: range?.to ?? null,
    search: normalizeSearch(filter.search),
    source: filter.source,
    ...(filter.sphere == null ? {} : { sphere: filter.sphere }),
    ...(filter.moneyPlaceId == null ? {} : { moneyPlaceId: filter.moneyPlaceId }),
  });
}

/**
 * Route parameters that open the list already filtered (from a report bar or category, or a Home
 * category). Untrusted: anything that does not parse is dropped, and the list opens unfiltered.
 */
const filterParamsSchema = z
  .object({
    type: z.enum(['income', 'expense']).optional(),
    categoryId: z.string().min(1).max(64).optional(),
    from: localDate.optional(),
    to: localDate.optional(),
    source: z.enum(FILTER_SOURCES).optional(),
    moneyPlaceId: z.string().min(1).max(64).optional(),
  })
  .refine((params) => (params.from === undefined) === (params.to === undefined), { message: 'A range needs both ends' });

export function filterFromParams(params: Readonly<Record<string, string | string[] | undefined>>): TransactionFilter | null {
  const single = (value: string | string[] | undefined) => (Array.isArray(value) ? undefined : value);
  const parsed = filterParamsSchema.safeParse({
    type: single(params.type),
    categoryId: single(params.categoryId),
    from: single(params.from),
    to: single(params.to),
    source: single(params.source),
    moneyPlaceId: single(params.moneyPlaceId),
  });
  if (!parsed.success) return null;
  const { type, categoryId, from, to, source, moneyPlaceId } = parsed.data;
  if (type === undefined && categoryId === undefined && from === undefined && source === undefined && moneyPlaceId === undefined) return null;
  const base: TransactionFilter = { ...NO_FILTER, type: type ?? null, categoryId: categoryId ?? null, source: source ?? null, ...(moneyPlaceId === undefined ? {} : { moneyPlaceId }) };
  return from !== undefined && to !== undefined ? customRangeFilter(base, from, to) : base;
}

/** Position after the last row of a page, in the list order (newest date, newest entry, then id). */
export const transactionCursorSchema = z
  .object({
    transactionDate: localDate,
    createdAt: z.string().min(1).max(40),
    id: z.string().min(1).max(64),
  })
  .strict();

export type TransactionCursor = z.infer<typeof transactionCursorSchema>;

export function cursorAfter(item: TransactionListItem): TransactionCursor {
  return { transactionDate: item.transactionDate, createdAt: item.createdAt, id: item.id };
}

export interface TransactionPage {
  readonly items: readonly TransactionListItem[];
  /** Null on the last page. */
  readonly nextCursor: TransactionCursor | null;
}

export interface TransactionSummary {
  readonly count: number;
  readonly expenseMinor: number;
  readonly incomeMinor: number;
}

/**
 * The figure the totals card leads with (D-283): Net when money went both ways, else the one side
 * there is, because Net would only repeat it.
 */
export function leadingFigure(summary: Pick<TransactionSummary, 'expenseMinor' | 'incomeMinor'>, type: TransactionType | null): 'net' | 'spent' | 'received' {
  if (summary.expenseMinor > 0 && summary.incomeMinor > 0) return 'net';
  return summary.incomeMinor > 0 || (type === 'income' && summary.expenseMinor === 0) ? 'received' : 'spent';
}

export interface DaySection {
  readonly date: LocalDate;
  readonly expenseMinor: number;
  readonly incomeMinor: number;
  readonly data: readonly TransactionListItem[];
}

/** One section per calendar date, in the order the rows arrive (newest first), with what they count that day. */
export function groupByDay(items: readonly TransactionListItem[]): DaySection[] {
  const sections: { date: LocalDate; data: TransactionListItem[] }[] = [];
  for (const item of items) {
    const last = sections[sections.length - 1];
    if (last && last.date === item.transactionDate) last.data.push(item);
    else sections.push({ date: item.transactionDate, data: [item] });
  }
  return sections.map((section) => ({
    date: section.date,
    data: section.data,
    expenseMinor: sumMinor(section.data.filter((item) => item.type === 'expense').map((item) => item.partMinor)),
    incomeMinor: sumMinor(section.data.filter((item) => item.type === 'income').map((item) => item.partMinor)),
  }));
}

/** One row of the flat entries feed: a day header or an entry, with its place in its day. */
export type FeedRow =
  | { readonly kind: 'day'; readonly key: string; readonly section: DaySection }
  | {
      readonly kind: 'entry';
      readonly key: string;
      readonly item: TransactionListItem;
      readonly first: boolean;
      readonly last: boolean;
    };

/**
 * Flattens day sections for a recycling list (FlashList takes one flat array): each day header is
 * followed by its entries. `stickyIndices` are the header rows, so a day's header stays on top
 * while its entries scroll under it.
 */
export function toFeedRows(sections: readonly DaySection[]): { rows: FeedRow[]; stickyIndices: number[] } {
  const rows: FeedRow[] = [];
  const stickyIndices: number[] = [];
  for (const section of sections) {
    stickyIndices.push(rows.length);
    rows.push({ kind: 'day', key: `day-${section.date}`, section });
    section.data.forEach((item, index) => {
      rows.push({ kind: 'entry', key: item.id, item, first: index === 0, last: index === section.data.length - 1 });
    });
  }
  return { rows, stickyIndices };
}
