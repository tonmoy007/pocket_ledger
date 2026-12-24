import type { LocalDate } from '@/domain/date/local-date';

import { sameKind, type ItemAmount, type ItemUnit } from './amount';
import { standardUnit, unitPriceMinor } from './item-report';

/**
 * What the list may cost (D-236 to D-238). A guess from the price paid last, or the user's own
 * expected price; it is never saved and never counted as spending.
 */

/** An older price says little about today's. */
export const PRICE_MAX_AGE_DAYS = 365;

export interface BasketRow {
  readonly id: string;
  readonly amount: ItemAmount | null;
  readonly expectedMinor: number | null;
}

export interface PastPrice {
  readonly boughtOn: LocalDate;
  readonly amount: ItemAmount | null;
  readonly paidMinor: number | null;
  /** The list row this purchase was ticked from. */
  readonly rowId: string | null;
}

export type RowPrice =
  /** On a receipt already: what this row really cost. */
  | { readonly source: 'paid'; readonly totalMinor: number }
  | { readonly source: 'own'; readonly totalMinor: number }
  | { readonly source: 'last'; readonly totalMinor: number; readonly boughtOn: LocalDate; readonly per: { readonly unit: ItemUnit; readonly priceMinor: number } | null };

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** `past` holds the item's purchases, newest first. Null when nothing says what this amount costs. */
export function rowPrice(row: BasketRow, past: readonly PastPrice[]): RowPrice | null {
  const paid = past.flatMap((purchase) => (purchase.rowId === row.id && purchase.paidMinor !== null ? [purchase.paidMinor] : []));
  if (paid.length > 0) return { source: 'paid', totalMinor: sum(paid) };
  if (row.expectedMinor !== null) return { source: 'own', totalMinor: row.expectedMinor };

  const { amount } = row;
  const usable = past.filter((purchase) => purchase.paidMinor !== null && (amount === null || (purchase.amount !== null && sameKind(purchase.amount, amount))));
  const boughtOn = usable[0]?.boughtOn;
  if (boughtOn === undefined) return null;
  const day = usable.filter((purchase) => purchase.boughtOn === boughtOn);
  const paidMinor = sum(day.map((purchase) => purchase.paidMinor ?? 0));
  if (amount === null) return { source: 'last', totalMinor: paidMinor, boughtOn, per: null };
  const base = sum(day.map((purchase) => purchase.amount?.base ?? 0));
  const twice = 2 * paidMinor * amount.base + base;
  // Beyond exact whole numbers there is no honest figure to show.
  if (base <= 0 || !Number.isSafeInteger(twice)) return null;
  const unit = standardUnit(amount.unit);
  return { source: 'last', totalMinor: Math.floor(twice / (2 * base)), boughtOn, per: { unit, priceMinor: unitPriceMinor(paidMinor, base, unit) } };
}

export interface BasketEstimate {
  /** Rounded to a whole taka, dollar and so on: it is only about right. */
  readonly aboutMinor: number;
  readonly priced: number;
  readonly total: number;
}

export function basketEstimate(prices: readonly (RowPrice | null)[]): BasketEstimate {
  const known = prices.flatMap((price) => (price === null ? [] : [price.totalMinor]));
  const exact = sum(known);
  if (!Number.isSafeInteger(exact)) throw new RangeError('Total is outside the safe integer range');
  const whole = Math.floor((exact + 50) / 100) * 100;
  return { aboutMinor: whole > 0 ? whole : exact, priced: known.length, total: prices.length };
}
