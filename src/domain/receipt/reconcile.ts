import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { sumMinor } from '@/domain/money/money';

/** Default allowance for printed rounding: ৳1.00. */
export const DEFAULT_TOLERANCE_MINOR = 100;

/** The rounding allowance in the ledger's currency: ৳1.00, but at least five cents where prices have cents. */
export function receiptTolerance(currency: CurrencyCode): number {
  return Math.max(5, scaleStep(DEFAULT_TOLERANCE_MINOR, currency));
}

export type CheckStatus = 'matched' | 'mismatch' | 'not_checked';
/** `tax_added`: subtotal + tax − discount. `tax_included`: prices already contain the tax. */
export type TotalRule = 'tax_added' | 'tax_included';
export type TotalBase = 'subtotal' | 'items_sum';

export interface ReconcileInput {
  readonly itemTotalsMinor: readonly number[];
  readonly subtotalMinor: number | null;
  readonly taxMinor: number | null;
  readonly discountMinor: number | null;
  readonly roundingMinor: number | null;
  readonly totalMinor: number | null;
}

export interface ReconcileResult {
  /** `incomplete` when there is no total, or nothing to compare it with. */
  readonly status: 'matched' | 'mismatch' | 'incomplete';
  readonly itemsSumMinor: number;
  /** Sum of the item lines against the printed subtotal. Catches a missing or doubled line. */
  readonly items: {
    readonly status: CheckStatus;
    /** Items sum − subtotal. Negative means lines are missing. */
    readonly differenceMinor: number;
  };
  /** The printed total against subtotal (or items sum), tax, discount and rounding. */
  readonly total: {
    readonly status: CheckStatus;
    readonly rule: TotalRule | null;
    readonly base: TotalBase | null;
    readonly expectedMinor: number | null;
    /** Printed total − expected total. */
    readonly differenceMinor: number;
  };
}

/**
 * Checks the arithmetic of a receipt in integer poisha. It only reports; it never changes
 * a value. The printed total always stays what was read or what the user typed.
 */
export function reconcileReceipt(input: ReconcileInput, toleranceMinor: number = DEFAULT_TOLERANCE_MINOR): ReconcileResult {
  const itemsSumMinor = sumMinor(input.itemTotalsMinor);
  const hasItems = input.itemTotalsMinor.length > 0;
  const within = (difference: number) => Math.abs(difference) <= toleranceMinor;

  const itemsDifference = input.subtotalMinor !== null && hasItems ? itemsSumMinor - input.subtotalMinor : 0;
  const itemsStatus: CheckStatus =
    input.subtotalMinor !== null && hasItems ? (within(itemsDifference) ? 'matched' : 'mismatch') : 'not_checked';
  const items = { status: itemsStatus, differenceMinor: itemsDifference };

  const base: TotalBase | null = input.subtotalMinor !== null ? 'subtotal' : hasItems ? 'items_sum' : null;
  if (input.totalMinor === null || base === null) {
    return {
      status: 'incomplete',
      itemsSumMinor,
      items,
      total: { status: 'not_checked', rule: null, base, expectedMinor: null, differenceMinor: 0 },
    };
  }

  const baseMinor = base === 'subtotal' ? (input.subtotalMinor ?? 0) : itemsSumMinor;
  const tax = input.taxMinor ?? 0;
  const afterDiscount = baseMinor - (input.discountMinor ?? 0) + (input.roundingMinor ?? 0);
  const withTaxAdded = afterDiscount + tax;

  let rule: TotalRule | null = null;
  let expectedMinor = withTaxAdded;
  if (within(input.totalMinor - withTaxAdded)) {
    rule = 'tax_added';
  } else if (tax !== 0 && within(input.totalMinor - afterDiscount)) {
    rule = 'tax_included';
    expectedMinor = afterDiscount;
  } else if (tax !== 0 && Math.abs(input.totalMinor - afterDiscount) < Math.abs(input.totalMinor - withTaxAdded)) {
    expectedMinor = afterDiscount;
  }

  const totalStatus: CheckStatus = rule === null ? 'mismatch' : 'matched';
  return {
    status: totalStatus === 'mismatch' || itemsStatus === 'mismatch' ? 'mismatch' : 'matched',
    itemsSumMinor,
    items,
    total: { status: totalStatus, rule, base, expectedMinor, differenceMinor: input.totalMinor - expectedMinor },
  };
}
