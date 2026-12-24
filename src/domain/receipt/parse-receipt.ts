import type { LocalDate } from '@/domain/date/local-date';
import { toAsciiDigits } from '@/domain/money/money';

import { findReceiptDate } from './parse-date';
import { reconcileReceipt } from './reconcile';
import type { ParsedItem, ParsedReceipt, ReceiptRow } from './types';

/**
 * Rule-based reader for English (Latin-script) retail receipts.
 * It never invents a value: anything it cannot read stays null or is listed in `unreadRows`,
 * and printed totals are passed through exactly as read.
 */

export interface ParseReceiptOptions {
  /** Device-local date, used to reject receipt dates in the future. */
  readonly today: LocalDate;
}

type RowKind = 'count' | 'payment' | 'subtotal' | 'rounding' | 'discount' | 'tax' | 'total_strong' | 'total_bare' | 'other';

/** Phrases that mean the amount to pay even when a payment word shares the row. */
const TOTAL_EXPLICIT = /\bgrand\s*total\b|\b[nh]e[tl]\s*(payable|amount|total|bill)\b|\b(total|amount)\s*(payable|due)\b/i;
const COUNT_ROW =
  /\b(total|no\.?|nos\.?|number)\s*(of\s*)?(items?|qty|quantity|pcs|pieces|lines?|sku|products?)\b|\bitems?\s*(count|sold|purchased)\b/i;
const PAYMENT_ROW =
  /\b(cash|change|card|paid|payment|tender(ed)?|received|bkash|nagad|rocket|upay|visa|master\s*card|amex|return(ed)?|points?|loyalty|you\s*saved?|savings?)\b/i;
const SUBTOTAL_ROW = /\bsub\s*[-.]?\s*total\b|\bgross\s*(total|amount)\b|\bitems?\s*total\b/i;
/** Payment lines that follow the totals. Only these, at the start of a row, end the item list. */
const PAYMENT_START = /^\W*(cash|change|card|paid|payment|tender(ed)?|received|bkash|nagad|rocket|upay|visa|master|amex|return(ed)?|points?)\b/i;
const ROUNDING_ROW = /\bround(ing|ed)\b|\bround\s*off\b|\badjust(ment)?\b/i;
const DISCOUNT_ROW = /\bdisc(ount)?\b|^\W*less\b|\brebate\b/i;
const TAX_ROW = /\b(vat|tax|gst)\b|^\W*s\.?\s*d\.?\s*[:(]?\s*[\d(]/i;
const TOTAL_INCLUDING_TAX = /\b(total|payable|net)\b.*\b(incl|inc|including|inclusive|with)\b.*\b(vat|tax)\b/i;
const TOTAL_STRONG =
  /\bgrand\s*total\b|\bnet\s*(payable|amount|total|bill|pay)\b|\b(total|amount|balance)\s*(payable|due)\b|\bpayable\b|\bbill\s*amount\b|\binvoice\s*(total|amount|value)\b|\btotal\s*(amount|bdt|tk|taka)\b/i;
const TOTAL_BARE = /^\W*total\b/i;

const TABLE_HEADER_COLUMNS: readonly RegExp[] = [
  /\b(items?|description|particulars?|products?|name)\b/i,
  /\b(qty|quantity|pcs)\b/i,
  /\b(rate|price|mrp)\b/i,
  /\b(amount|amt|total|value)\b/i,
];
const UNIT_WORD = /^(kg|kgs|g|gm|gms|pc|pcs|pkt|ltr|lt|l|ml|ea|nos|units?|dz|doz|pack|box|btl)\.?$/i;
const SERIAL_COLUMN = /^\W*(sl|s\.?\s*n|sr|no|#)\b/i;
/** "Act. MRP= 25.00" under an item: the printed retail price, repeated for reference. */
const MRP_REFERENCE = /^\W*(act(ual)?\.?\s*)?m\.?r\.?p\.?\s*[=:]/i;
/** A serial number ("1", "2.") or a product code ("A151891206", "2814737") printed before the numbers. */
const SERIAL_TOKEN = /^\d{1,3}[.)]?$/;
const CODE_TOKEN = /^[A-Za-z]{0,3}-?\d{4,}[A-Za-z]?$/;
/** An article code in capitals and digits ("GBVTELERE0141"), printed before the name under an "Article" column. */
const ARTICLE_CODE_TOKEN = /^[A-Z]{3,}[A-Z0-9]*\d{3,}$/;
const ARTICLE_COLUMN = /\b(article|code|sku|barcode)\b/i;
/** A unit column ("UM", "Unit") printed after the name: "... 500gm EA". */
const UNIT_COLUMN = /\b(um|uom)\b/i;
const GLUED_UNIT = /^(.*\d)EA$/;
/** A currency word printed after an amount as its own word: "310.00 Tk." */
const CURRENCY_TOKEN = /^(tk\.?|taka|৳|rs\.?|[$€£₹¥]|bdt|inr|pkr|npr|usd|eur|gbp|sar|aed|qar|myr|rm|sgd|cad|aud|jpy|\/-)$/i;
/** The same, written against the digits: "৳310.00", "$4.50", "310.00tk". */
const MARK_BEFORE = /^((?:us|s|c|a)?\$|[৳€£₹¥]|(?:tk|rs)\.?|rm|bdt|inr|pkr|npr|usd|eur|gbp|sar|aed|qar|myr|sgd|cad|aud|jpy)/i;
const MARK_AFTER = /(tk\.?|[৳€£₹¥]|bdt|inr|pkr|npr|usd|eur|gbp|sar|aed|qar|myr|sgd|cad|aud|jpy|\/[-=])$/i;

const META_ROW =
  /\b(invoice|inv|bill|receipt|memo|order|token|date|time|cashier|counter|terminal|pos|served|customer|member|bin|mushak|tin|tel|phone|mobile|cell|hotline|helpline|fax|email|address|road|rd|house|floor|level|plot|block|sector|avenue|outlet|branch)\b|www\.|\.com|@|#/i;

/** Within this, quantity × unit price and the line total are the same line with one digit misread. */
const LINE_PRODUCT_TOLERANCE_MINOR = 100;
/** A weighed quantity (three or four decimals) may round the line total by one poisha either way. */
const WEIGHED_ROUNDING_MINOR = 1;
/** Quantities are read in ten-thousandths: a shop scale prints up to four decimals ("0.3813"). */
const QUANTITY_SCALE = 10_000;
const MAX_QUANTITY_SCALED = 999 * QUANTITY_SCALE;
/** Whole numbers this long are barcodes or ids, not amounts. */
const MAX_PLAIN_INTEGER_DIGITS = 6;

interface NumberToken {
  /** Signed poisha, or null when the token has three or four decimals and so cannot be money. */
  readonly minor: number | null;
  /** Absolute value in ten-thousandths, for reading quantities without floating point. */
  readonly scaled: number;
  readonly decimals: number;
  readonly negative: boolean;
}

/** A decimal number in which the engine read a zero as "O" or a one as "l", "I" or "|". */
const DECIMAL_WITH_LETTERS = /^[-(−]?[\dOoIl|,]*\d[\dOoIl|,]*\.[\dOoIl|]{1,3}\)?-?$/;

/**
 * Repairs the ways OCR breaks a printed amount apart: "2,250. 00", "2,250 .00" and
 * "2, 250.00" are each one number. Only spacing is changed, plus a decimal point that was read as a space between two amounts; no digit is guessed.
 */
function joinSplitNumbers(text: string): string {
  return text
    // "90.00 0 00 56.70": a lost decimal point between two amounts ("0.00"). Repeated for runs.
    .replace(/(\d\.\d{2}\s+)(\d{1,6}) (\d{2})(?=\s+[\d,]*\d\.\d{2}(?:\s|$))/g, '$1$2.$3')
    .replace(/(\d),\s+(\d{3})(?!\d)/g, '$1,$2')
    .replace(/(\d)\s*\.\s+(\d{2})(?![\d.])/g, '$1.$2')
    .replace(/(\d)\s+\.(\d{2})(?![\d.])/g, '$1.$2');
}

function readNumber(token: string): NumberToken | null {
  const repaired = DECIMAL_WITH_LETTERS.test(token) ? token.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1') : token;
  let text = toAsciiDigits(repaired)
    .replace(MARK_BEFORE, '')
    .replace(MARK_AFTER, '');
  let negative = false;
  if (/^\(.+\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith('-') || text.startsWith('−')) {
    negative = true;
    text = text.slice(1);
  } else if (text.endsWith('-')) {
    negative = true;
    text = text.slice(0, -1);
  }
  const match = /^(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d{1,4}))?$/.exec(text);
  if (!match) return null;
  const whole = (match[1] ?? '').replace(/,/g, '');
  const fraction = match[2] ?? '';
  if (fraction.length === 0 && whole.length > MAX_PLAIN_INTEGER_DIGITS) return null;
  if (whole.length > 10) return null;
  const magnitude = Number(whole);
  const minor = fraction.length <= 2 ? magnitude * 100 + Number(fraction.padEnd(2, '0')) : null;
  return {
    minor: minor === null ? null : negative ? -minor : minor,
    scaled: magnitude * QUANTITY_SCALE + Number(fraction.padEnd(4, '0')),
    decimals: fraction.length,
    negative,
  };
}

interface PositionedNumber {
  readonly value: NumberToken;
  /** Index of the token this number came from. */
  readonly tokenIndex: number;
}

interface RowTail {
  readonly tokens: readonly string[];
  /** Trailing numbers of the row, left to right. */
  readonly numbers: readonly PositionedNumber[];
}

const MULTIPLY_SIGN = /^[xX×*@]$/;
const EMPTY_TAIL: RowTail = { tokens: [], numbers: [] };

function splitTail(text: string): RowTail {
  const tokens = joinSplitNumbers(text)
    .split(/\s+/)
    .filter((token) => token.length > 0);
  while (tokens.length > 1 && CURRENCY_TOKEN.test(tokens[tokens.length - 1] ?? '') && readNumber(tokens[tokens.length - 2] ?? '') !== null) {
    tokens.pop();
  }
  const numbers: PositionedNumber[] = [];
  for (let index = tokens.length - 1; index >= 0; index--) {
    const token = tokens[index] ?? '';
    const plain = readNumber(token);
    if (plain) {
      numbers.unshift({ value: plain, tokenIndex: index });
      continue;
    }
    if (numbers.length === 0) break;
    if (MULTIPLY_SIGN.test(token)) continue;
    if (token === '-' || token === '(-)') {
      const first = numbers[0];
      if (first && first.value.minor !== null && !first.value.negative) {
        numbers[0] = { ...first, value: { ...first.value, minor: -first.value.minor, negative: true } };
      }
      continue;
    }
    // "1.250 KG x 60.00": a unit between a quantity and the rest of the numbers.
    if (UNIT_WORD.test(token) && readNumber(tokens[index - 1] ?? '') !== null) continue;
    const joined = /^(.+?)[xX×*@](.+)$/.exec(token);
    const left = joined ? readNumber(joined[1] ?? '') : null;
    const right = joined ? readNumber(joined[2] ?? '') : null;
    if (left && right) {
      numbers.unshift({ value: left, tokenIndex: index }, { value: right, tokenIndex: index });
      continue;
    }
    const leading = /^[xX×*@](.+)$/.exec(token);
    const afterSign = leading ? readNumber(leading[1] ?? '') : null;
    if (afterSign) {
      numbers.unshift({ value: afterSign, tokenIndex: index });
      continue;
    }
    const trailing = /^(.+)[xX×*@]$/.exec(token);
    const beforeSign = trailing ? readNumber(trailing[1] ?? '') : null;
    if (beforeSign) {
      numbers.unshift({ value: beforeSign, tokenIndex: index });
      continue;
    }
    break;
  }
  return { tokens, numbers };
}

/** Tokens to the left of the last `consumed` numbers. */
function tokensBefore(tail: RowTail, consumed: number): readonly string[] {
  const first = tail.numbers[tail.numbers.length - consumed];
  const before = first ? tail.tokens.slice(0, first.tokenIndex) : [...tail.tokens];
  while (before.length > 0 && MULTIPLY_SIGN.test(before[before.length - 1] ?? '')) before.pop();
  return before;
}

function isDecimalAmount(token: string): boolean {
  const value = readNumber(token);
  return value !== null && value.minor !== null && value.decimals === 2;
}

function hasLetters(text: string): boolean {
  return /\p{L}/u.test(text);
}

function looksLikeQuantity(token: NumberToken): boolean {
  if (token.negative) return false;
  return token.decimals >= 3 || (token.decimals === 0 && token.scaled <= MAX_QUANTITY_SCALED);
}

type ProductMatch = 'exact' | 'close' | 'none';

/** Compares quantity × unit price with the line total, in integers. */
function matchProduct(quantity: NumberToken, unitPrice: NumberToken, total: NumberToken): ProductMatch {
  if (unitPrice.minor === null || total.minor === null || quantity.negative) return 'none';
  const difference = Math.abs(Math.round((quantity.scaled * Math.abs(unitPrice.minor)) / QUANTITY_SCALE) - Math.abs(total.minor));
  const allowed = quantity.scaled % QUANTITY_SCALE === 0 ? 0 : WEIGHED_ROUNDING_MINOR;
  if (difference <= allowed) return 'exact';
  return difference <= LINE_PRODUCT_TOLERANCE_MINOR ? 'close' : 'none';
}

function productMatches(quantity: NumberToken, unitPrice: NumberToken, total: NumberToken): boolean {
  return matchProduct(quantity, unitPrice, total) !== 'none';
}

function quantityValue(token: NumberToken): number | null {
  return token.scaled > 0 ? token.scaled / QUANTITY_SCALE : null;
}

function cleanName(tokens: readonly string[]): string {
  return tokens
    .join(' ')
    .replace(/^[\s*#=:.\-–|]+/, '')
    .replace(/[\s*=:\-–|]+$/, '')
    .trim();
}

interface ItemNumbers {
  readonly consumed: number;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  readonly needsReview: boolean;
}

function readPair(candidate: NumberToken, totalMinor: number): ItemNumbers {
  if (looksLikeQuantity(candidate)) {
    return {
      consumed: 2,
      quantity: quantityValue(candidate),
      unitPriceMinor: candidate.scaled === QUANTITY_SCALE ? Math.abs(totalMinor) : null,
      needsReview: false,
    };
  }
  if (candidate.minor !== null) {
    return {
      consumed: 2,
      quantity: candidate.minor === totalMinor ? 1 : null,
      unitPriceMinor: Math.abs(candidate.minor),
      needsReview: false,
    };
  }
  return { consumed: 1, quantity: null, unitPriceMinor: null, needsReview: false };
}

function readColumns(numbers: readonly NumberToken[], totalMinor: number): ItemNumbers {
  const total = numbers[numbers.length - 1];
  const middle = numbers[numbers.length - 2];
  const outer = numbers[numbers.length - 3];
  if (!total || !middle) return { consumed: 1, quantity: null, unitPriceMinor: null, needsReview: false };
  if (!outer) return readPair(middle, totalMinor);

  // Quantity, price, discount, amount, exactly. Shops differ on the amount: some print it after
  // the discount, some before it (the discount then comes off once, in the totals block).
  const first = numbers[numbers.length - 4];
  if (
    first &&
    // "1.00" is a quantity here too: the exact sum below rules out a misread.
    (looksLikeQuantity(first) || (first.decimals === 2 && !first.negative && first.scaled <= MAX_QUANTITY_SCALED)) &&
    outer.minor !== null &&
    outer.minor >= 0 &&
    middle.minor !== null &&
    middle.minor >= 0 &&
    middle.decimals === 2 &&
    total.minor !== null &&
    [total.minor, total.minor + middle.minor].includes(Math.round((first.scaled * outer.minor) / QUANTITY_SCALE))
  ) {
    return { consumed: 4, quantity: quantityValue(first), unitPriceMinor: outer.minor, needsReview: false };
  }

  if (productMatches(outer, middle, total) || productMatches(middle, outer, total)) {
    const quantityFirst = looksLikeQuantity(outer) || !looksLikeQuantity(middle) || outer.minor === null;
    const quantityToken = quantityFirst ? outer : middle;
    const priceToken = quantityFirst ? middle : outer;
    return {
      consumed: 3,
      quantity: quantityValue(quantityToken),
      unitPriceMinor: priceToken.minor === null ? null : Math.abs(priceToken.minor),
      // Nearly but not exactly equal: a digit on this line was probably misread.
      needsReview: matchProduct(quantityToken, priceToken, total) !== 'exact',
    };
  }
  if (looksLikeQuantity(outer) && middle.minor !== null && middle.decimals === 2) {
    // Three columns are present but do not multiply out: one of them was misread.
    return { consumed: 3, quantity: quantityValue(outer), unitPriceMinor: Math.abs(middle.minor), needsReview: true };
  }
  return readPair(middle, totalMinor);
}

/** Reads one row as a purchased item. Returns null when the row does not end in an amount. */
function readItem(tail: RowTail, nameOverride?: readonly string[], dropSerial = false): ParsedItem | null {
  const values = tail.numbers.map((entry) => entry.value);
  const totalMinor = values[values.length - 1]?.minor;
  if (totalMinor === null || totalMinor === undefined) return null;

  const columns = readColumns(values, totalMinor);
  let nameTokens = nameOverride ?? tokensBefore(tail, columns.consumed);
  if (dropSerial && nameTokens.length > 1 && /^\d{1,3}[.)]?$/.test(nameTokens[0] ?? '')) {
    nameTokens = nameTokens.slice(1);
  }
  const name = cleanName(nameTokens);
  if (!hasLetters(name)) return null;
  return {
    name,
    quantity: columns.quantity,
    unitPriceMinor: columns.unitPriceMinor,
    totalMinor,
    needsReview: columns.needsReview,
  };
}

/** True when only a serial number or product code stands before the row's numbers. */
function hasOnlyCodeBeforeNumbers(tail: RowTail): boolean {
  const values = tail.numbers.map((entry) => entry.value);
  const totalMinor = values[values.length - 1]?.minor;
  if (totalMinor === null || totalMinor === undefined || values.length < 2) return false;
  const before = tokensBefore(tail, readColumns(values, totalMinor).consumed);
  return before.every((token) => SERIAL_TOKEN.test(token) || CODE_TOKEN.test(token));
}

function hasMatchingColumns(tail: RowTail): boolean {
  const [a, b, c] = tail.numbers.slice(-3).map((entry) => entry.value);
  return tail.numbers.length >= 3 && a !== undefined && b !== undefined && c !== undefined && productMatches(a, b, c);
}

/** Levenshtein distance between two short words. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** Label words of the totals block, used to join a word the text reader split ("Sub To tal"). */
const LABEL_WORDS: ReadonlySet<string> = new Set(['subtotal', 'total', 'amount', 'discount', 'payable', 'grand', 'net', 'change', 'paid']);

/** Marks after a label word: its colon, and what a badly printed last letter leaves ("Discoun!::"). */
const LABEL_END = /[:;.,!|'’]+$/;

const FUZZY_LABEL_WORDS: readonly string[] = ['subtotal', 'total', 'amount', 'discount', 'payable'];

/**
 * The row text as a label, with the text reader's usual slips in label words undone: a word split
 * by spaces ("Sub To tal", "Am ount") and "m" read as "rn" or "ns" ("Arnount", "Ansount"). Only
 * used to tell what kind of row this is; item names and amounts are never taken from it.
 */
export function repairLabel(text: string): string {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  const fix = (word: string): string => {
    const lower = word.toLowerCase().replace(LABEL_END, '');
    if (!/^[a-z]+$/.test(lower) || LABEL_WORDS.has(lower)) return word;
    const repaired = lower.replace(/rn|ns(?=ou)/g, 'm');
    if (LABEL_WORDS.has(repaired)) return repaired;
    // One slip in a short word ("Tota"), two in a long one ("Anounti"); never in words under 4
    // letters, and only towards the amount words, so a name ("Orange") never becomes "change".
    if (repaired.length < 4) return word;
    const allowed = repaired.length >= 7 ? 2 : 1;
    for (const label of FUZZY_LABEL_WORDS) {
      if (editDistance(repaired, label) <= allowed) return label;
    }
    return word;
  };
  const out: string[] = [];
  for (let index = 0; index < words.length; index++) {
    let joined = false;
    for (const span of [3, 2]) {
      const parts = words.slice(index, index + span);
      parts.push((parts.pop() ?? '').replace(LABEL_END, ''));
      if (parts.length < span || !parts.every((part) => /^[A-Za-z-]+$/.test(part))) continue;
      const candidate = parts.join('').replace(/-/g, '').toLowerCase();
      if (LABEL_WORDS.has(candidate)) {
        out.push(candidate);
        index += span - 1;
        joined = true;
        break;
      }
    }
    if (!joined) out.push(fix(words[index] ?? ''));
  }
  return out.join(' ');
}

function classify(text: string, tail: RowTail): RowKind {
  // Quantity × price = amount only happens on item rows, whatever words the name contains.
  if (hasMatchingColumns(tail)) return 'other';
  if (COUNT_ROW.test(text)) return 'count';
  if (TOTAL_EXPLICIT.test(text) || TOTAL_INCLUDING_TAX.test(text)) return 'total_strong';
  if (PAYMENT_ROW.test(text)) return 'payment';
  if (SUBTOTAL_ROW.test(text)) return 'subtotal';
  if (ROUNDING_ROW.test(text)) return 'rounding';
  if (DISCOUNT_ROW.test(text)) return 'discount';
  if (TAX_ROW.test(text)) return 'tax';
  if (TOTAL_STRONG.test(text)) return 'total_strong';
  if (TOTAL_BARE.test(text)) return 'total_bare';
  return 'other';
}

function isTableHeader(text: string): boolean {
  if (/\d/.test(text) || COUNT_ROW.test(text)) return false;
  return TABLE_HEADER_COLUMNS.filter((column) => column.test(text)).length >= 2;
}

function lastAmount(tail: RowTail): number | null {
  for (let index = tail.numbers.length - 1; index >= 0; index--) {
    const minor = tail.numbers[index]?.value.minor;
    if (minor !== null && minor !== undefined) return minor;
  }
  return null;
}

/**
 * A totals line whose decimal point was read as a space: "Net Amount 57 00" is 57.00, not 0.
 * Only for labelled totals rows, where the amount is the last thing printed.
 */
function spacedAmount(tail: RowTail): number | null {
  const last = tail.numbers[tail.numbers.length - 1];
  const before = tail.numbers[tail.numbers.length - 2];
  if (!last || !before || last.tokenIndex !== before.tokenIndex + 1) return null;
  if (last.value.decimals !== 0 || before.value.decimals !== 0 || before.value.negative) return null;
  if ((tail.tokens[last.tokenIndex] ?? '').length !== 2) return null;
  return (before.value.scaled / QUANTITY_SCALE) * 100 + last.value.scaled / QUANTITY_SCALE;
}

function isNumbersOnly(tail: RowTail): boolean {
  return tail.numbers.length > 0 && tokensBefore(tail, tail.numbers.length).length === 0;
}

function endsInDecimalAmount(tail: RowTail): boolean {
  const last = tail.numbers[tail.numbers.length - 1]?.value;
  return last !== undefined && last.minor !== null && last.decimals === 2;
}

function hasNameBeforeNumbers(tail: RowTail): boolean {
  return tokensBefore(tail, tail.numbers.length).some(hasLetters);
}

function findMerchant(rows: readonly ReceiptRow[], limit: number): string | null {
  let fallback: string | null = null;
  for (const row of rows.slice(0, limit)) {
    const name = cleanName([row.text]);
    const letters = (name.match(/\p{L}/gu) ?? []).length;
    if (letters < 3) continue;
    fallback ??= name;
    const alphanumeric = (name.match(/[\p{L}\p{N}]/gu) ?? []).length;
    if (!META_ROW.test(name) && letters / alphanumeric >= 0.5) return name;
  }
  return fallback;
}

function findDate(rows: readonly ReceiptRow[], today: LocalDate): string | null {
  for (const row of rows) {
    if (!/\bdate\b|\bdt\b/i.test(row.text)) continue;
    const labelled = findReceiptDate(row.text, today);
    if (labelled) return labelled;
  }
  for (const row of rows) {
    const any = findReceiptDate(row.text, today);
    if (any) return any;
  }
  return null;
}

/** Bengali script, if an engine ever returns it. */
const BENGALI_SCRIPT = /[\u0980-\u09FF]/;
const LATIN_LETTERS = /[a-z]/gi;
const VOWELS = /[aeiouy]/gi;
/** A word that mixes letters with symbols inside it ("S/IG", "ar|T"), as Latin OCR does with other scripts. */
const BROKEN_WORD = /[a-z][^a-z0-9\s.,'&()-]+[a-z]/i;
const MIN_LETTERS_TO_JUDGE = 6;
const MAX_VOWEL_SHARE = 0.12;

/**
 * True when an item name looks like a non-Latin script (most likely Bangla) that the Latin
 * reader turned into letters: Bengali characters, almost no vowels, or several words broken
 * by symbols. A heuristic to tune on real receipts; it only ever marks a line for review.
 */
export function looksLikeOtherScript(name: string): boolean {
  if (BENGALI_SCRIPT.test(name)) return true;
  const letters = (name.match(LATIN_LETTERS) ?? []).length;
  if (letters < MIN_LETTERS_TO_JUDGE) return false;
  const vowels = (name.match(VOWELS) ?? []).length;
  if (vowels / letters < MAX_VOWEL_SHARE) return true;
  return name.split(/\s+/).filter((word) => BROKEN_WORD.test(word)).length >= 2;
}

const SUMMARY_KINDS: ReadonlySet<RowKind> = new Set(['count', 'subtotal', 'rounding', 'tax', 'total_strong', 'total_bare']);

/** How far a damaged "Sub-Total" label may be from the word and still be taken for it. */
const DAMAGED_SUBTOTAL_DISTANCE = 3;

/**
 * The row of a subtotal whose label is badly printed ("Sub T tal: 3,440.25") and was therefore
 * read as the last purchase. Both must hold: the label still resembles "subtotal", and the
 * printed total follows from that amount. Otherwise the row stays an item.
 */
function findDamagedSubtotal(parsed: ParsedReceipt): number | null {
  const item = parsed.items[parsed.items.length - 1];
  const from = parsed.itemRows[parsed.itemRows.length - 1];
  if (!item || !from || from.length !== 1 || parsed.items.length < 2) return null;
  if (parsed.subtotalMinor !== null || parsed.totalMinor === null) return null;
  if (item.quantity !== null || item.unitPriceMinor !== null) return null;
  const label = item.name.toLowerCase().replace(/[^a-z]/g, '');
  if (editDistance(label, 'subtotal') > DAMAGED_SUBTOTAL_DISTANCE) return null;
  const check = reconcileReceipt({ ...parsed, itemTotalsMinor: [], subtotalMinor: item.totalMinor });
  return check.total.status === 'matched' ? (from[0] ?? null) : null;
}

export function parseReceipt(rows: readonly ReceiptRow[], options: ParseReceiptOptions): ParsedReceipt {
  const parsed = readReceipt(rows, options, null);
  const subtotalRow = findDamagedSubtotal(parsed);
  return subtotalRow === null ? parsed : readReceipt(rows, options, subtotalRow);
}

/** `subtotalRow`: a row known to be the subtotal although its label does not say so. */
function readReceipt(rows: readonly ReceiptRow[], options: ParseReceiptOptions, subtotalRow: number | null): ParsedReceipt {
  const tails = rows.map((row) => splitTail(row.text));
  const labels = rows.map((row) => repairLabel(row.text));
  const kinds = rows.map((_, index) =>
    index === subtotalRow ? 'subtotal' : classify(labels[index] ?? '', tails[index] ?? EMPTY_TAIL),
  );

  const startsSummary = (index: number): boolean => {
    const kind = kinds[index] ?? 'other';
    if (SUMMARY_KINDS.has(kind)) return true;
    if (kind === 'payment') return PAYMENT_START.test(labels[index] ?? '');
    // A discount line among the items is printed negative; a positive one opens the totals block.
    return kind === 'discount' && (lastAmount(tails[index] ?? EMPTY_TAIL) ?? 0) >= 0;
  };

  const headerIndex = rows.findIndex((row) => isTableHeader(row.text));
  // A header printed on two rows ("Sl. Article Description UM" over "Quantity Unit Price …").
  const aboveHeader = headerIndex > 0 ? (rows[headerIndex - 1]?.text ?? '') : '';
  const headerText =
    headerIndex < 0 ? '' : `${/\d/.test(aboveHeader) ? '' : aboveHeader} ${rows[headerIndex]?.text ?? ''}`.trim();
  const stripSerial =
    headerIndex >= 0 && (SERIAL_COLUMN.test(rows[headerIndex]?.text ?? '') || (!/\d/.test(aboveHeader) && SERIAL_COLUMN.test(aboveHeader)));
  const stripArticle = ARTICLE_COLUMN.test(headerText);
  const stripUnit = UNIT_COLUMN.test(headerText);
  /** The name tokens of a name row, without the serial, article code and unit columns around it. */
  const nameColumn = (text: string, dropSerial: boolean): string[] => {
    let tokens = text.split(/\s+/).filter((token) => token.length > 0);
    if (dropSerial && stripSerial && tokens.length > 1 && SERIAL_TOKEN.test(tokens[0] ?? '')) tokens = tokens.slice(1);
    if (stripArticle && tokens.length > 1 && ARTICLE_CODE_TOKEN.test(tokens[0] ?? '')) tokens = tokens.slice(1);
    if (stripUnit && tokens.length > 1) {
      const last = tokens[tokens.length - 1] ?? '';
      if (UNIT_WORD.test(last)) tokens = tokens.slice(0, -1);
      // A long name runs into the unit column: "Cleaner Citrus 9EA".
      else if (GLUED_UNIT.test(last)) tokens = [...tokens.slice(0, -1), last.replace(GLUED_UNIT, '$1')];
    }
    return tokens;
  };

  let itemsStart: number;
  if (headerIndex >= 0) {
    itemsStart = headerIndex + 1;
  } else {
    itemsStart = rows.findIndex((row, index) => {
      const tail = tails[index];
      return (
        tail !== undefined &&
        !startsSummary(index) &&
        !META_ROW.test(row.text) &&
        endsInDecimalAmount(tail) &&
        hasNameBeforeNumbers(tail)
      );
    });
    if (itemsStart < 0) itemsStart = rows.length;
  }

  let itemsEnd = rows.length;
  for (let index = itemsStart; index < rows.length; index++) {
    if (startsSummary(index)) {
      itemsEnd = index;
      break;
    }
  }
  if (itemsStart === rows.length) {
    const firstSummary = rows.findIndex((_, index) => startsSummary(index));
    itemsStart = firstSummary >= 0 ? firstSummary : rows.length;
    itemsEnd = itemsStart;
  }

  const items: ParsedItem[] = [];
  const itemRows: number[][] = [];
  const unreadRows: string[] = [];
  let otherScriptRows = 0;
  const pushItem = (item: ParsedItem, from: number[]) => {
    if (looksLikeOtherScript(item.name)) {
      otherScriptRows += 1;
      items.push({ ...item, needsReview: true });
    } else {
      items.push(item);
    }
    itemRows.push(from);
  };

  for (let index = itemsStart; index < itemsEnd; index++) {
    const row = rows[index];
    const tail = tails[index];
    if (!row || !tail) continue;
    const nextTail = index + 1 < itemsEnd ? tails[index + 1] : undefined;
    const nextIsNumbers = nextTail !== undefined && isNumbersOnly(nextTail) && nextTail.numbers.length >= 2;
    const named = hasLetters(row.text);

    if (named && nextIsNumbers && nextTail && !endsInDecimalAmount(tail)) {
      // Two-line layout: the name on one row, quantity, price and amount on the next.
      const combined = readItem(nextTail, nameColumn(row.text, true));
      if (combined) {
        pushItem(combined, [index, index + 1]);
        index += 1;
        continue;
      }
    }

    if (MRP_REFERENCE.test(row.text)) continue;

    const nextRow = index + 1 < itemsEnd ? rows[index + 1] : undefined;
    if (
      nextRow &&
      nextTail &&
      endsInDecimalAmount(tail) &&
      hasOnlyCodeBeforeNumbers(tail) &&
      hasLetters(nextRow.text) &&
      !endsInDecimalAmount(nextTail) &&
      !MRP_REFERENCE.test(nextRow.text)
    ) {
      // Numbers first, name below: "1 A151891206 1.0000 25.00 0.00 25.00", then the name.
      // The serial is on the numbers row, so a leading number in the name ("7 Up") is kept.
      const combined = readItem(tail, nameColumn(nextRow.text, false));
      if (combined) {
        pushItem(combined, [index, index + 1]);
        index += 1;
        continue;
      }
    }

    const item = readItem(tail, undefined, stripSerial);
    if (item) {
      if (kinds[index] === 'discount') {
        pushItem({ ...item, totalMinor: -Math.abs(item.totalMinor), quantity: null, unitPriceMinor: null, needsReview: true }, [index]);
      } else {
        pushItem(item, [index]);
      }
      continue;
    }
    // A row with a printed amount that could not be read as an item may be a missed purchase.
    if (tail.tokens.some(isDecimalAmount)) {
      unreadRows.push(row.text);
    }
  }

  let subtotalMinor: number | null = null;
  let roundingMinor: number | null = null;
  let taxMinor: number | null = null;
  let discountMinor: number | null = null;
  let taxClosed = false;
  let discountClosed = false;
  let strongTotal: number | null = null;
  const bareTotals: number[] = [];

  const isSumLine = (index: number) => /\btotal\b/i.test(labels[index] ?? '');

  for (let index = itemsEnd; index < rows.length; index++) {
    const labelIndex = index;
    const tail = tails[index];
    const kind = kinds[index] ?? 'other';
    if (!tail) continue;
    const labelled = kind !== 'other' && kind !== 'count' && kind !== 'payment';
    let amount = (labelled ? spacedAmount(tail) : null) ?? lastAmount(tail);
    if (amount === null && labelled) {
      const nextTail = tails[index + 1];
      if (nextTail && isNumbersOnly(nextTail) && nextTail.numbers.length === 1) {
        amount = lastAmount(nextTail);
        if (amount !== null) index += 1;
      }
    }

    if (kind !== 'tax' && taxMinor !== null) taxClosed = true;
    if (kind !== 'discount' && discountMinor !== null) discountClosed = true;
    if (amount === null) continue;

    switch (kind) {
      case 'subtotal':
        subtotalMinor ??= Math.abs(amount);
        break;
      case 'rounding':
        roundingMinor ??= amount;
        break;
      case 'tax':
        if (isSumLine(labelIndex)) {
          // "Total VAT" already is the sum of the tax lines above it.
          taxMinor = Math.abs(amount);
          taxClosed = true;
        } else if (!taxClosed) {
          // Only the first block of tax lines counts; a later repeat is a tax summary table.
          taxMinor = (taxMinor ?? 0) + Math.abs(amount);
        }
        break;
      case 'discount':
        if (isSumLine(labelIndex)) {
          discountMinor = Math.abs(amount);
          discountClosed = true;
        } else if (!discountClosed) {
          discountMinor = (discountMinor ?? 0) + Math.abs(amount);
        }
        break;
      case 'total_strong':
        strongTotal ??= Math.abs(amount);
        break;
      case 'total_bare':
        bareTotals.push(Math.abs(amount));
        break;
      case 'count':
      case 'payment':
      case 'other':
        break;
      default: {
        const exhaustive: never = kind;
        return exhaustive;
      }
    }
  }

  let totalMinor: number | null = strongTotal;
  const firstBare = bareTotals[0];
  const lastBare = bareTotals[bareTotals.length - 1];
  if (totalMinor === null) {
    totalMinor = lastBare ?? null;
    // Two different "Total" lines: the first is the amount before tax and discount.
    if (subtotalMinor === null && firstBare !== undefined && firstBare !== lastBare) subtotalMinor = firstBare;
  } else if (subtotalMinor === null && firstBare !== undefined && firstBare !== totalMinor) {
    // "Total" printed above a stronger "Net payable" is the amount before tax and discount.
    subtotalMinor = firstBare;
  }

  return {
    merchant: findMerchant(rows, headerIndex >= 0 ? headerIndex : itemsStart),
    receiptDate: findDate(rows, options.today),
    items,
    subtotalMinor,
    taxMinor,
    discountMinor,
    roundingMinor,
    totalMinor,
    unreadRows,
    itemRows,
    otherScriptRows,
  };
}
