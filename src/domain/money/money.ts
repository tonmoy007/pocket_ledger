import type { Language } from '@/domain/settings/settings';

import { symbolPrefix } from './currency';

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

/** ৳99,99,99,999.99. Keeps every sum of realistic ledgers far inside the safe-integer range. */
export const MAX_AMOUNT_MINOR = 99_999_999_999;

export function toAsciiDigits(text: string): string {
  return text.replace(/[০-৯]/g, (digit) => String(BENGALI_DIGITS.indexOf(digit as (typeof BENGALI_DIGITS)[number])));
}

export function toBengaliDigits(text: string): string {
  return text.replace(/[0-9]/g, (digit) => BENGALI_DIGITS[Number(digit)] ?? digit);
}

/**
 * Parses a decimal taka amount ("1,200.50", "৳ ১২০০", "-0.25") to signed integer poisha.
 * String operations only: no floating-point money arithmetic.
 * Returns null for anything that is not a plain amount with at most two decimals.
 */
export function parseAmountToMinor(input: string): number | null {
  const cleaned = toAsciiDigits(input)
    .replace(/৳|bdt|taka|tk\.?/gi, '')
    .replace(/[\s,]/g, '');
  const match = /^([+-]?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const [, sign, whole = '0', fraction = ''] = match;
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) return null;
  return sign === '-' && minor !== 0 ? -minor : minor;
}

export function groupSouthAsian(whole: string): string {
  if (whole.length <= 3) return whole;
  const groups: string[] = [];
  const head = whole.slice(0, -3);
  for (let end = head.length; end > 0; end -= 2) {
    groups.unshift(head.slice(Math.max(0, end - 2), end));
  }
  return `${groups.join(',')},${whole.slice(-3)}`;
}

function splitMinor(minor: number): { negative: boolean; whole: string; fraction: string } {
  if (!Number.isSafeInteger(minor)) {
    throw new RangeError('Amount must be a safe integer number of poisha');
  }
  const digits = String(Math.abs(minor)).padStart(3, '0');
  return { negative: minor < 0, whole: digits.slice(0, -2), fraction: digits.slice(-2) };
}

/** The user's choices that decide how an amount is written; screens get it from `useTranslation`. */
export interface MoneyFormat {
  readonly language: Language;
  /** Currency symbol from Settings (D-204). */
  readonly symbol: string;
}

export interface FormatAmountOptions {
  /** Prefix with the symbol. Default true. */
  readonly symbol?: boolean;
  /** Show ".00" for whole amounts. Default false. */
  readonly alwaysShowFraction?: boolean;
}

/** Display format: South Asian grouping, Latin digits in English, Bengali digits in Bangla. */
export function formatAmount(minor: number, format: MoneyFormat, options: FormatAmountOptions = {}): string {
  const { negative, whole, fraction } = splitMinor(minor);
  const showFraction = options.alwaysShowFraction === true || fraction !== '00';
  const body = `${groupSouthAsian(whole)}${showFraction ? `.${fraction}` : ''}`;
  const localized = format.language === 'bn' ? toBengaliDigits(body) : body;
  return `${negative ? '−' : ''}${options.symbol === false ? '' : symbolPrefix(format.symbol)}${localized}`;
}

/** Plain editable form for text inputs: "1200.50", ASCII digits, no grouping. */
export function formatAmountForInput(minor: number): string {
  const { negative, whole, fraction } = splitMinor(minor);
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

export function sumMinor(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  if (!Number.isSafeInteger(total)) {
    throw new RangeError('Sum of amounts is outside the safe integer range');
  }
  return total;
}

/** A formatted amount split around its currency symbol, so the symbol can be drawn smaller. */
export interface AmountParts {
  /** A sign before the symbol ("−", "+"), or "". */
  readonly sign: string;
  /** The currency symbol, or "" when the text has none. */
  readonly symbol: string;
  /** Everything after the symbol: digits, grouping, fraction, or a mask such as "••••". */
  readonly value: string;
}

/**
 * Splits text from `formatAmount` (or a masked "৳ ••••") at its first `symbol`. Joining the three
 * parts gives the text back, so screen readers and tests still read the whole amount.
 */
export function splitAmount(text: string, symbol: string): AmountParts {
  const at = text.indexOf(symbol);
  if (at < 0) return { sign: '', symbol: '', value: text };
  return { sign: text.slice(0, at), symbol, value: text.slice(at + symbol.length) };
}
