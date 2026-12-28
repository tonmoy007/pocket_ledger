import { addDays, makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import type { DateRange } from '@/domain/transaction/transaction-query';

import { amountKind, sameKind, type AmountKind, type ItemAmount, type ItemUnit } from './amount';

/**
 * What one item cost and how often it was bought (D-232 to D-235). Worked out from the purchases when
 * shown, never stored, and never added to any spending total. What a unit of it costs: item-prices.ts.
 */
export const ITEM_REPORT_PERIODS = ['months3', 'year'] as const;
export type ItemReportPeriod = (typeof ITEM_REPORT_PERIODS)[number];

export interface ReportPurchase {
  readonly boughtOn: LocalDate;
  readonly amount: ItemAmount | null;
  readonly paidMinor: number | null;
  readonly merchant: string | null;
  readonly merchantKey: string | null;
}

export interface ItemReport {
  readonly spentMinor: number;
  /** Days it was bought. */
  readonly times: number;
  /** Days on which every purchase has a price. */
  readonly pricedTimes: number;
  /** Days on which every purchase has an amount. */
  readonly measuredTimes: number;
  /** One sum for each kind of amount: 20 litres, or 5 kg and 2 packs. */
  readonly amounts: readonly ItemAmount[];
}

/** The last three months up to today, or this year up to today. */
export function itemReportRange(period: ItemReportPeriod, today: LocalDate): DateRange {
  const [year, month, day] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)), Number(today.slice(8, 10))];
  if (period === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  const [fromYear, fromMonth] = month > 3 ? [year, month - 3] : [year - 1, month + 9];
  // 31 May goes back to the end of February.
  for (let last = day; last >= 28; last -= 1) {
    const date = makeLocalDate(fromYear, fromMonth, last);
    if (date !== null) return { from: addDays(date, 1), to: today };
  }
  const date = makeLocalDate(fromYear, fromMonth, day);
  if (date === null) throw new RangeError('Date outside the supported calendar years');
  return { from: addDays(date, 1), to: today };
}

/** The unit prices are told in: a kilo or a litre, and for things counted, what the user counts in. */
export function standardUnit(unit: ItemUnit): ItemUnit {
  const kind: AmountKind = amountKind(unit);
  return kind === 'weight' ? 'kg' : kind === 'volume' ? 'l' : unit;
}

const UNIT_BASE: Readonly<Record<ItemUnit, number>> = { kg: 1000, g: 1, l: 1000, ml: 1, piece: 1, dozen: 12, hali: 4, pack: 1, bunch: 1 };

/** Paid ÷ amount for one unit, in whole minor units, half up. Integers only. */
export function unitPriceMinor(paidMinor: number, base: number, unit: ItemUnit): number {
  const twice = 2 * paidMinor * UNIT_BASE[unit] + base;
  if (!Number.isSafeInteger(twice)) throw new RangeError('Price is outside the safe integer range');
  return Math.floor(twice / (2 * base));
}

export function groupBy<T>(entries: readonly T[], keyOf: (entry: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const own = groups.get(keyOf(entry));
    if (own === undefined) groups.set(keyOf(entry), [entry]);
    else own.push(entry);
  }
  return groups;
}

/** The report over purchases that are already limited to its period, in any order. */
export function itemReport(purchases: readonly ReportPurchase[]): ItemReport {
  const oldestFirst = [...purchases].sort((a, b) => a.boughtOn.localeCompare(b.boughtOn));
  const days = [...groupBy(oldestFirst, (purchase) => purchase.boughtOn).values()];
  const amounts: ItemAmount[] = [];
  for (const { amount } of oldestFirst) {
    if (amount === null) continue;
    const index = amounts.findIndex((sum) => sameKind(sum, amount));
    const sum = amounts[index];
    if (sum === undefined) amounts.push(amount);
    // Told in the latest unit; 1 dozen and 5 pieces are 17 pieces.
    else amounts[index] = { base: sum.base + amount.base, unit: amountKind(amount.unit) === 'count' && (sum.base + amount.base) % UNIT_BASE[amount.unit] !== 0 ? 'piece' : amount.unit };
  }
  return {
    spentMinor: oldestFirst.reduce((sum, purchase) => sum + (purchase.paidMinor ?? 0), 0),
    times: days.length,
    pricedTimes: days.filter((day) => day.every((purchase) => purchase.paidMinor !== null)).length,
    measuredTimes: days.filter((day) => day.every((purchase) => purchase.amount !== null)).length,
    amounts: amounts.map((sum) => (sum.unit === 'g' && sum.base >= 1000 ? { ...sum, unit: 'kg' } : sum.unit === 'ml' && sum.base >= 1000 ? { ...sum, unit: 'l' } : sum)),
  };
}

/** A grocery entry and the receipts it is linked to. */
export interface GroceryEntry {
  readonly amountMinor: number;
  readonly receiptIds: readonly string[];
}

/**
 * How much of the grocery spending the item prices explain. An entry is never explained beyond what
 * was paid (a discount makes the lines add up to more), and no receipt counts twice when two entries
 * share it.
 */
export function explainedSpending(entries: readonly GroceryEntry[], pricedByReceipt: ReadonlyMap<string, number>): { readonly explainedMinor: number; readonly totalMinor: number } {
  const left = new Map(pricedByReceipt);
  let explainedMinor = 0;
  let totalMinor = 0;
  for (const { amountMinor, receiptIds } of entries) {
    totalMinor += amountMinor;
    let open = amountMinor;
    for (const id of receiptIds) {
      const used = Math.min(open, left.get(id) ?? 0);
      left.set(id, (left.get(id) ?? 0) - used);
      open -= used;
    }
    explainedMinor += amountMinor - open;
  }
  if (!Number.isSafeInteger(totalMinor)) throw new RangeError('Total is outside the safe integer range');
  return { explainedMinor, totalMinor };
}
