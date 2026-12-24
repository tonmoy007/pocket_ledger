import { smallestUnitMinor, type CurrencyCode } from './currency';
import { MAX_AMOUNT_MINOR, toAsciiDigits } from './money';

/**
 * Converting saved amounts at one rate the user typed (D-207). Integers only: the rate is held in
 * millionths and every product is a BigInt, so no amount passes through a floating-point number.
 */

export const RATE_DECIMALS = 6;
const RATE_SCALE = 10n ** BigInt(RATE_DECIMALS);

/** `per_new`: "1 USD = 122.50 BDT", from taka to dollars. `per_old`: "1 USD = 122.50 BDT", from dollars to taka. */
export type RateDirection = 'per_new' | 'per_old';

export interface ConversionRate {
  readonly direction: RateDirection;
  /** What was typed, cleaned up: ASCII digits, no grouping, no trailing zeros. */
  readonly text: string;
}

/** Reads a typed rate, with Bangla digits and commas allowed. Null unless it is a plain number above zero with at most six decimals. */
export function parseRate(input: string, direction: RateDirection): ConversionRate | null {
  const cleaned = toAsciiDigits(input).replace(/[\s,]/g, '');
  const match = /^(\d{1,9})(?:\.(\d{0,6}))?$/.exec(cleaned);
  if (match === null) return null;
  const whole = (match[1] ?? '').replace(/^0+(?=\d)/, '');
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (/^0*$/.test(whole + fraction)) return null;
  return { direction, text: fraction === '' ? whole : `${whole}.${fraction}` };
}

function scaledRate(text: string): bigint {
  const [whole = '0', fraction = ''] = text.split('.');
  return BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(RATE_DECIMALS, '0'));
}

/** Rounds half away from zero, to the smallest unit of the new currency. */
function convertRounded(minor: number, rate: ConversionRate, unit: bigint): bigint {
  const scaled = scaledRate(rate.text);
  const [numerator, denominator] = rate.direction === 'per_new' ? [RATE_SCALE, scaled] : [scaled, RATE_SCALE];
  const size = BigInt(Math.abs(minor)) * numerator;
  const step = denominator * unit;
  const rounded = ((size * 2n + step) / (step * 2n)) * unit;
  return minor < 0 ? -rounded : rounded;
}

export interface Converter {
  /** A saved amount. One that would become zero becomes the smallest amount instead, so nothing disappears. */
  amount(minor: number): number;
  /** A difference between amounts, where zero is a fair answer. */
  difference(minor: number): number;
  readonly unitMinor: number;
}

export function createConverter(rate: ConversionRate, to: CurrencyCode): Converter {
  const unitMinor = smallestUnitMinor(to);
  const difference = (minor: number) => Number(convertRounded(minor, rate, BigInt(unitMinor)));
  return {
    unitMinor,
    difference,
    amount(minor) {
      const converted = difference(minor);
      if (converted !== 0 || minor === 0) return converted;
      return minor < 0 ? -unitMinor : unitMinor;
    },
  };
}

/**
 * Moves the cents that rounding left over onto the largest parts, so `parts` add up to `target`. A part
 * never drops below `floor`; what the largest can't take goes to the next one. Returns the new parts in
 * the same order.
 */
export function settleParts(parts: readonly number[], target: number, floor: number): number[] {
  const settled = [...parts];
  let left = target - settled.reduce((sum, part) => sum + part, 0);
  if (left === 0 || settled.length === 0) return settled;
  const order = settled.map((_, index) => index).sort((a, b) => (settled[b] ?? 0) - (settled[a] ?? 0) || a - b);
  for (const index of order) {
    const part = settled[index] ?? 0;
    const moved = left > 0 ? left : Math.max(left, Math.min(0, floor - part));
    settled[index] = part + moved;
    left -= moved;
    if (left === 0) break;
  }
  return settled;
}

/**
 * The largest amount that would round to nothing at this rate, 0 when none does. Such amounts are kept
 * as the smallest amount, and the user is told how many entries that is.
 */
export function largestVanishing(converter: Converter): number {
  let low = 0;
  let high = MAX_AMOUNT_MINOR;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (converter.difference(middle) === 0) low = middle;
    else high = middle - 1;
  }
  return low;
}
