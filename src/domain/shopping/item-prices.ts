import { addDays, type LocalDate } from '@/domain/date/local-date';
import { lineKey } from '@/domain/lines/normalize';

import { amountKind, type ItemAmount, type ItemUnit } from './amount';
import { groupBy, standardUnit, unitPriceMinor, type ReportPurchase } from './item-report';

/**
 * What an item usually costs, what it cost last and which shop is the cheapest (D-301 to D-303). Only
 * from what the user paid; worked out when shown and never stored.
 */

/** With fewer prices, nothing is called usual or unusual. */
export const MIN_PRICES = 3;
/** Prices go up over the years, so an older one says little about what is usual now. */
export const USUAL_DAYS = 365;
/** A shop whose last price is older than this keeps its place in the list but is not called cheapest. */
export const RECENT_DAYS = 60;

export interface PricedPurchase extends ReportPurchase {
  readonly id: string;
  /** The receipt line or typed line it is on. */
  readonly lineId: string | null;
  readonly printed: string | null;
  readonly priceChecked: boolean;
}

/** What one unit cost at one shop on one day. Several lines there are one price. */
export interface PricePoint {
  readonly date: LocalDate;
  readonly priceMinor: number;
  readonly merchant: string | null;
  readonly merchantKey: string | null;
  /** The names on the lines, as printed. */
  readonly printed: readonly string[];
}

/** A price so far from the usual one that it is probably another size or kind. */
export interface OddPrice {
  readonly purchaseId: string;
  readonly date: LocalDate;
  readonly priceMinor: number;
  readonly merchant: string | null;
  readonly printed: string | null;
  /** The line to give an item of its own; null for a price typed by hand. */
  readonly lineId: string | null;
  /** No normal price has this printed name, so its other lines can go to that item as well. */
  readonly ownName: boolean;
}

export interface ShopLatest {
  readonly merchant: string | null;
  readonly merchantKey: string | null;
  /** The latest price there, not an average. */
  readonly priceMinor: number;
  readonly date: LocalDate;
  /** Days bought there with a price. */
  readonly times: number;
  /** Bought there in the last 60 days, so its price can be compared. */
  readonly recent: boolean;
}

export interface CheapestShop {
  readonly merchantKey: string;
  readonly merchant: string;
  readonly priceMinor: number;
  /** `same`: another shop costs at most 5% more, so there is no real difference. */
  readonly kind: 'cheapest' | 'same';
}

export interface ItemPrices {
  readonly unit: ItemUnit;
  /** Packs and bunches differ in size, so their prices compare only roughly. */
  readonly rough: boolean;
  /** Oldest first, from the last 12 months; just the latest one when all are older. Without the odd ones. */
  readonly points: readonly PricePoint[];
  readonly last: PricePoint;
  /** The middle price of the last 12 months, or null with fewer than three. */
  readonly usualMinor: number | null;
  /** Last minus usual; 0 when they are within 5%. Null without a usual price. */
  readonly fromUsualMinor: number | null;
  /** Newest first. */
  readonly odd: readonly OddPrice[];
  /** The ones that can be compared from cheapest up, then the older ones, latest first. */
  readonly shops: readonly ShopLatest[];
  readonly cheapest: CheapestShop | null;
}

type Priced = PricedPurchase & { readonly amount: ItemAmount; readonly paidMinor: number };

const daysOf = (purchases: readonly ReportPurchase[]) => new Set(purchases.map((purchase) => purchase.boughtOn)).size;

/** The middle value; between two, the half rounded up. */
export function medianMinor(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const upper = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const lower = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
  return Math.ceil((lower + upper) / 2);
}

/** Within 5% of the smaller one. */
function aboutSame(a: number, b: number): boolean {
  return Math.abs(a - b) * 20 <= Math.min(a, b);
}

/** More than twice, or less than half. */
function farApart(a: number, b: number): boolean {
  return Math.max(a, b) > 2 * Math.min(a, b);
}

function toPoint(lines: readonly Priced[], unit: ItemUnit): PricePoint {
  const [first] = lines as readonly [Priced, ...Priced[]];
  return {
    date: first.boughtOn,
    priceMinor: unitPriceMinor(
      lines.reduce((sum, line) => sum + line.paidMinor, 0),
      lines.reduce((sum, line) => sum + line.amount.base, 0),
      unit,
    ),
    merchant: lines.at(-1)?.merchant ?? null,
    merchantKey: first.merchantKey,
    printed: [...new Set(lines.flatMap((line) => line.printed ?? []))],
  };
}

/** Prices in different kinds of unit never mix: the kind with the most days wins, then the latest. */
function mainKind(priced: readonly Priced[]): readonly Priced[] {
  const kinds = [...groupBy(priced, (purchase) => amountKind(purchase.amount.unit)).values()];
  kinds.sort((a, b) => daysOf(b) - daysOf(a) || (b.at(-1)?.boughtOn ?? '').localeCompare(a.at(-1)?.boughtOn ?? ''));
  return kinds[0] ?? [];
}

function findCheapest(shops: readonly ShopLatest[], avoid: ReadonlySet<string>): CheapestShop | null {
  const named = shops.filter((shop) => shop.recent && shop.merchantKey !== null);
  const best = named.find((shop) => shop.merchantKey !== null && !avoid.has(shop.merchantKey));
  const next = named.find((shop) => shop !== best);
  if (best === undefined || next === undefined || best.merchantKey === null || best.merchant === null) return null;
  // Too far apart to be the same thing, with too few prices to say which one is odd.
  if (farApart(best.priceMinor, next.priceMinor)) return null;
  return { merchantKey: best.merchantKey, merchant: best.merchant, priceMinor: best.priceMinor, kind: aboutSame(best.priceMinor, next.priceMinor) ? 'same' : 'cheapest' };
}

/** Null when no purchase has both a price and an amount. `avoid`: shops the user would not buy it at again. */
export function itemPrices(purchases: readonly PricedPurchase[], today: LocalDate, avoid: ReadonlySet<string> = new Set()): ItemPrices | null {
  const oldestFirst = [...purchases].sort((a, b) => a.boughtOn.localeCompare(b.boughtOn));
  const priced = oldestFirst.filter((purchase): purchase is Priced => purchase.amount !== null && purchase.paidMinor !== null);
  const from = addDays(today, -USUAL_DAYS);
  const inYear = priced.filter((purchase) => purchase.boughtOn >= from);
  const lastDay = priced.at(-1)?.boughtOn;
  const own = mainKind(inYear.length > 0 ? inYear : priced.filter((purchase) => purchase.boughtOn === lastDay));
  const latest = own.at(-1);
  if (latest === undefined) return null;
  const unit = standardUnit(latest.amount.unit);
  const kind = amountKind(latest.amount.unit);

  const priceOf = (purchase: Priced) => unitPriceMinor(purchase.paidMinor, purchase.amount.base, unit);
  const middle = own.length >= MIN_PRICES ? medianMinor(own.map(priceOf)) : null;
  const isOdd = (purchase: Priced) => middle !== null && !purchase.priceChecked && farApart(priceOf(purchase), middle);
  const counted = own.filter((purchase) => !isOdd(purchase));
  // Unusual means fewer than half: when the prices fall in two halves, neither is the odd one.
  const usable = counted.length * 2 > own.length ? counted : own;
  const oddOnes = usable === counted ? own.filter(isOdd) : [];

  const points = [...groupBy(usable, (purchase) => `${purchase.boughtOn} ${purchase.merchantKey ?? ''}`).values()].map((lines) => toPoint(lines, unit));
  const last = points.at(-1) as PricePoint;
  const usualMinor = points.length >= MIN_PRICES ? medianMinor(points.map((point) => point.priceMinor)) : null;

  const recentFrom = addDays(today, -RECENT_DAYS);
  const shops = [...groupBy(points, (point) => point.merchantKey ?? '').values()].map((visits): ShopLatest => {
    const { merchant, merchantKey, priceMinor, date } = visits.at(-1) as PricePoint;
    return { merchant, merchantKey, priceMinor, date, times: visits.length, recent: date >= recentFrom };
  });
  shops.sort((a, b) => Number(b.recent) - Number(a.recent) || (a.recent ? a.priceMinor - b.priceMinor : 0) || b.date.localeCompare(a.date));

  const normalNames = new Set(usable.map((purchase) => (purchase.printed === null ? null : lineKey(purchase.printed))));
  const rough = kind === 'pack' || kind === 'bunch';
  return {
    unit,
    rough,
    points,
    last,
    usualMinor,
    fromUsualMinor: usualMinor === null ? null : aboutSame(last.priceMinor, usualMinor) ? 0 : last.priceMinor - usualMinor,
    odd: oddOnes
      .map((purchase) => {
        const key = purchase.printed === null ? null : lineKey(purchase.printed);
        return {
          purchaseId: purchase.id,
          date: purchase.boughtOn,
          priceMinor: priceOf(purchase),
          merchant: purchase.merchant,
          printed: purchase.printed,
          lineId: purchase.lineId,
          ownName: key !== null && !normalNames.has(key),
        };
      })
      .reverse(),
    shops,
    cheapest: rough ? null : findCheapest(shops, avoid),
  };
}
