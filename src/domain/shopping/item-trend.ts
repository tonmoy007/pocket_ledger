import type { LocalDate } from '@/domain/date/local-date';
import { rangeList, toPeriodSums, type PeriodSums, type TrendRanges } from '@/domain/report/spend-trend';
import type { DateRange } from '@/domain/transaction/transaction-query';

import type { ItemAmount } from './amount';
import { groupBy, itemReport } from './item-report';
import { lineNames } from './receipt-line';

/**
 * What was bought in a period, item by item (D-291): priced lines of receipts and typed lists behind
 * saved expenses. Line prices as printed, as in the item report (D-232).
 */
export interface BoughtLine {
  readonly name: string;
  readonly totalMinor: number;
  readonly receiptId: string;
  readonly boughtOn: LocalDate;
  readonly amount: ItemAmount | null;
  readonly item: TrendItem | null;
}

export interface TrendItem {
  readonly id: string;
  readonly name: string | null;
  readonly builtinKey: string | null;
  readonly icon: string | null;
}

export type ItemTrendRow = {
  readonly key: string;
  readonly totalMinor: number;
  /** Null for a custom range. */
  readonly sums: PeriodSums | null;
} & (
  | {
      readonly kind: 'item';
      readonly item: TrendItem;
      /** Days it was bought in the period. */
      readonly times: number;
      /** All that was bought, when every line says how much and the amounts add up. */
      readonly amount: ItemAmount | null;
    }
  /** A printed name not matched to an item yet, as on its newest line, and the receipt that line is on. */
  | { readonly kind: 'printed'; readonly printed: string; readonly receiptId: string }
  /** Lines the user does not follow, and lines without a readable name. */
  | { readonly kind: 'other' }
);

const OTHER = 'other';

/**
 * One row per item, then per printed name, largest first; the lines nobody follows come last as one.
 * `lines` are oldest first and cover every range. `answers` is what the user said a printed name is:
 * null for "not an item to follow".
 */
export function itemTrendRows(lines: readonly BoughtLine[], answers: ReadonlyMap<string, string | null>, range: DateRange, ranges: TrendRanges | null): ItemTrendRow[] {
  const keyOf = (line: BoughtLine) => {
    if (line.item !== null) return `item:${line.item.id}`;
    const { key } = lineNames(line.name, null);
    return key === null || answers.get(key) === null ? OTHER : `name:${key}`;
  };
  const inside = ({ from, to }: DateRange) => (line: BoughtLine) => from <= line.boughtOn && line.boughtOn <= to;
  const sum = (own: readonly BoughtLine[]) => {
    const total = own.reduce((minor, line) => minor + line.totalMinor, 0);
    if (!Number.isSafeInteger(total)) throw new RangeError('Total is outside the safe integer range');
    return total;
  };
  const rows: ItemTrendRow[] = [];
  for (const [key, own] of groupBy(lines, keyOf)) {
    const shown = own.filter(inside(range));
    const last = shown.at(-1);
    if (last === undefined) continue;
    const base = { key, totalMinor: sum(shown), sums: ranges === null ? null : toPeriodSums(rangeList(ranges).map((part) => sum(own.filter(inside(part))))) };
    if (key === OTHER) rows.push({ ...base, kind: 'other' });
    else if (last.item === null) rows.push({ ...base, kind: 'printed', printed: last.name, receiptId: last.receiptId });
    else {
      const { times, measuredTimes, amounts } = itemReport(shown.map((line) => ({ boughtOn: line.boughtOn, amount: line.amount, paidMinor: line.totalMinor, merchant: null, merchantKey: null })));
      rows.push({ ...base, kind: 'item', item: last.item, times, amount: measuredTimes === times && amounts.length === 1 ? (amounts[0] ?? null) : null });
    }
  }
  return rows.sort((a, b) => Number(a.kind === 'other') - Number(b.kind === 'other') || b.totalMinor - a.totalMinor || a.key.localeCompare(b.key));
}
