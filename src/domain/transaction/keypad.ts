import { MAX_AMOUNT_MINOR, groupSouthAsian, parseAmountToMinor, toBengaliDigits } from '@/domain/money/money';
import type { Language } from '@/domain/settings/settings';

/** The keys of the quick-add keypad. */
export const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'] as const;
export type KeypadKey = (typeof KEYPAD_KEYS)[number];

/**
 * The amount typed on the keypad after one more key, as plain ASCII ("1250.5"). A key that
 * would make the amount invalid (a third decimal, a second point, more than the largest amount
 * the ledger stores) leaves it as it was, so the user never sees a number that cannot be saved.
 */
export function pressKey(text: string, key: KeypadKey): string {
  if (key === 'back') return text.slice(0, -1);
  if (key === '.') {
    if (text.includes('.')) return text;
    return text.length === 0 ? '0.' : `${text}.`;
  }
  const [, fraction] = text.split('.');
  if (fraction !== undefined && fraction.length >= 2) return text;
  // No leading zeros: "0" then "5" is "5".
  const next = text === '0' ? key : `${text}${key}`;
  const minor = parseAmountToMinor(next);
  if (minor === null || minor > MAX_AMOUNT_MINOR) return text;
  return next;
}

/** The typed amount in poisha, or null while nothing above zero is typed. */
export function keypadMinor(text: string): number | null {
  if (text.length === 0) return null;
  const minor = parseAmountToMinor(text.endsWith('.') ? text.slice(0, -1) : text);
  return minor !== null && minor > 0 ? minor : null;
}

/**
 * The typed amount as shown above the keypad: South Asian grouping, the fraction exactly as typed
 * (so "12." keeps its point while the user types), Bengali digits in Bangla. "0" while empty.
 */
export function keypadDisplay(text: string, language: Language): string {
  const [whole = '', fraction] = text.split('.');
  const body = `${groupSouthAsian(whole.length === 0 ? '0' : whole)}${fraction === undefined ? '' : `.${fraction}`}`;
  return language === 'bn' ? toBengaliDigits(body) : body;
}
