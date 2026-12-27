import { parseAmountToMinor, toAsciiDigits } from '@/domain/money/money';

import type { ReceiptRow } from './types';

/**
 * Card machine (POS terminal) slips: the paper a shop's card machine prints. A slip has no items
 * and usually no "Total", only "AMOUNT", under the bank's name and a block of terminal codes.
 * The amount is passed through as printed; anything that had to be worked out from damaged print
 * is marked for the user to check.
 */

/** Words and codes a card machine prints. Several different ones together make a slip. */
const SLIP_MARKS: readonly RegExp[] = [
  /\bt\.?i\.?d\b|\bterminal\s*id\b/i,
  /\bm\.?i\.?d\b|\bmerchant\s*id\b/i,
  /\bapp(r|roval|rv)?\.?\s*code\b|\bauth(orization)?\.?\s*(code|no|id)\b/i,
  /\br\.?r\.?n\b|\bref(erence)?\.?\s*no\b/i,
  /\bstan\b|\btrace\s*(no|#)?/i,
  /\bbatch\s*(no|#|:|\d)/i,
  /\baid\b\W*[a-z]?\d{4,}/i,
  /\bt\.?v\.?r\b|\bt\.?s\.?i\b/i,
  /[*xX•]{4,}[\s-]*\d{4}\b/,
  /\b(customer|merchant|bank)\s*copy\b/i,
  /\bcard\s*issuer\b|\bcardholder\b/i,
  /\b(pin\s*verified|no\s*signature|contactless|nfc)\b/i,
];
const MIN_SLIP_MARKS = 3;

/** The total a slip may print with a tip comes before the bare amount. */
const SLIP_LABELS: readonly RegExp[] = [
  /\b(grand\s*)?total\b/i,
  /\b(?:amount|amt|b?amount)\b/i,
  /^\W*(sale|purchase)\b/i,
];
/** "I agree to pay the above amount": the label words inside the small print. */
const SMALL_PRINT = /agree|\b(above|pay|according|issuer|refund|thanks?)\b/i;
const BANK_ROW = /\bb[au]n[kh]\b|\bplc\b|\bq-?cash\b|\b(visa|master\s*card|amex|american\s*express|unionpay|nexus)\b/i;

/** Money as printed, or with the thousands comma read as a full stop ("3.045.00"). */
const PRINTED = /(?:^|[^\d.,])(\d{1,3}(?:,\d{2,3})+\.\d{2}|\d+\.\d{2})(?![\d.,]*\d)/;
/** "TK 1250": without decimals only right after a currency mark. */
const MARKED_WHOLE = /(?:tk|bdt|৳)\.?\s*(\d{1,3}(?:,\d{2,3})+|\d{1,6})(?![\d.,]*\d)/i;
const DOTTED_THOUSANDS = /(?:^|[^\d.,])(\d{1,3}(?:\.\d{3})+\.\d{2})(?!\d)/;

export interface SlipAmount {
  readonly minor: number;
  /** False when the number or its label was damaged and the amount is a careful reading of it. */
  readonly certain: boolean;
}

export interface CardSlip {
  readonly merchant: string | null;
  readonly amount: SlipAmount | null;
}

function amountIn(text: string): SlipAmount | null {
  const ascii = toAsciiDigits(text);
  const dotted = DOTTED_THOUSANDS.exec(ascii)?.[1];
  const raw = dotted === undefined ? (PRINTED.exec(ascii) ?? MARKED_WHOLE.exec(ascii))?.[1] : `${dotted.slice(0, -3).replace(/\./g, '')}${dotted.slice(-3)}`;
  if (raw === undefined) return null;
  const minor = parseAmountToMinor(raw);
  return minor === null || minor <= 0 ? null : { minor, certain: dotted === undefined };
}

/** How many different kinds of card machine marks the rows hold, and the first row with one. */
function marksOf(rows: readonly ReceiptRow[]): { readonly count: number; readonly firstRow: number } {
  let firstRow = rows.length;
  const count = SLIP_MARKS.filter((mark) => {
    const at = rows.findIndex((row) => mark.test(row.text));
    if (at >= 0) firstRow = Math.min(firstRow, at);
    return at >= 0;
  }).length;
  return { count, firstRow };
}

function findAmount(rows: readonly ReceiptRow[]): SlipAmount | null {
  for (const label of SLIP_LABELS) {
    for (let index = 0; index < rows.length; index++) {
      const text = rows[index]?.text ?? '';
      if (!label.test(text) || SMALL_PRINT.test(text)) continue;
      const beside = amountIn(text);
      if (beside) return beside;
      // Damaged print or a crease can push the number a row up or down from its label.
      for (const near of [index + 1, index - 1]) {
        const found = amountIn(rows[near]?.text ?? '');
        if (found) return found;
      }
    }
  }
  // The label itself was not read. One amount on the whole slip is still the amount.
  const all = rows.flatMap((row) => amountIn(row.text) ?? []);
  const [first] = all;
  return first !== undefined && all.every((amount) => amount.minor === first.minor) ? { ...first, certain: false } : null;
}

function findShop(rows: readonly ReceiptRow[], nameOf: (row: ReceiptRow) => string | null): string | null {
  const names = rows.flatMap((row) => (BANK_ROW.test(row.text) ? [] : (nameOf(row) ?? [])));
  // The machine prints the shop in capitals; a bank's slogan above it is not.
  return names.find((name) => name === name.toUpperCase()) ?? names[0] ?? null;
}

/**
 * Reads the rows as a card slip, or returns null when they are not one. A shop receipt that ends
 * in a card payment block is not a slip: its purchases are printed above the first terminal code.
 *
 * `nameOf` gives a row's text as a shop name, or null when the row cannot be one.
 */
export function readCardSlip(rows: readonly ReceiptRow[], nameOf: (row: ReceiptRow) => string | null): CardSlip | null {
  const marks = marksOf(rows);
  if (marks.count < MIN_SLIP_MARKS) return null;
  const header = rows.slice(0, marks.firstRow);
  if (header.some((row) => amountIn(row.text) !== null)) return null;
  return { merchant: findShop(header, nameOf), amount: findAmount(rows.slice(marks.firstRow)) };
}
