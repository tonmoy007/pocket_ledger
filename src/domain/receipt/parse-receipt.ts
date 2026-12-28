import type { LocalDate } from '@/domain/date/local-date';
import { toAsciiDigits } from '@/domain/money/money';

import { readCardSlip, type CardSlip } from './card-slip';
import { findReceiptDate } from './parse-date';
import { reconcileReceipt } from './reconcile';
import { misreadLetters } from './stitch';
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
/** "Amount : 1,650.00" in the totals block is the sum before discount and tax. */
const AMOUNT_LABEL_ROW = /^\W*amount\s*:/i;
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
/** "Sl.", also read as "SI" or "SIN". */
const SERIAL_COLUMN = /^\W*(s[il1|]n?|s\.?\s*n|sr|no|#)(?![a-z0-9])/i;
/** "Act. MRP= 25.00" under an item: the printed retail price, repeated for reference. "Act" is often damaged. */
const MRP_REFERENCE = /^\W*(?:[a-z0-9]{1,6}\W{0,3})?m\W?r\W?p\W{0,2}[=:≈]/i;
/** A serial number ("1", "2.") or a product code ("A151891206", "2814737") printed before the numbers. */
const SERIAL_TOKEN = /^\d{1,3}[.)]?$/;
const CODE_TOKEN = /^[A-Za-z]{0,3}-?\d{4,}[A-Za-z]?$/;
/** An article code in capitals and digits ("GBVTELERE0141"), printed before the name under an "Article" column. */
const ARTICLE_CODE_TOKEN = /^[A-Z]{3,}[A-Z0-9]*\d{3,}$/;
const ARTICLE_COLUMN = /\b(article|code|sku|barcode)\b/i;
/** A unit column ("UM", "Unit") printed after the name: "... 500gm EA". */
const UNIT_COLUMN = /\b(um|uom)\b/i;
const GLUED_UNIT = /^(.*\d[a-z]{0,3})EA$/;
/** A currency word printed after an amount as its own word: "310.00 Tk.", also misread as "T." or "TR." */
const CURRENCY_TOKEN = /^(t[krx]?\.?|taka|৳|rs\.?|[$€£₹¥]|bdt|inr|pkr|npr|usd|eur|gbp|sar|aed|qar|myr|rm|sgd|cad|aud|jpy|\/-)$/i;
/** The same, written against the digits: "৳310.00", "$4.50", "310.00tk". */
const MARK_BEFORE = /^((?:us|s|c|a)?\$|[৳€£₹¥]|(?:tk|rs)\.?|rm|bdt|inr|pkr|npr|usd|eur|gbp|sar|aed|qar|myr|sgd|cad|aud|jpy)/i;
const MARK_AFTER = /(tk\.?|[৳€£₹¥]|bdt|inr|pkr|npr|usd|eur|gbp|sar|aed|qar|myr|sgd|cad|aud|jpy|\/[-=])$/i;

const META_ROW =
  /\b(invoice|inv|bill|receipt|memo|order|token|date|time|cashier|counter|terminal|pos|served|customer|member|bin|mushak|tin|tel|phone|mobile|cell|hotline|helpline|fax|email|address|road|rd|house(?=\W*(?:no\b|#|\d))|floor|level|plot|block|sector|avenue|outlet|branch)\b|www\.|\.com|@|#/i;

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
const DECIMAL_WITH_LETTERS = /^[-(−]?[\dOoIl|,]*\d[\dOoIl|,]*\.[\dOoIl|]{1,4}\)?-?$/;

/**
 * Repairs the ways OCR breaks a printed amount apart: "2,250. 00", "2,250 .00" and
 * "2, 250.00" are each one number. Only spacing is changed, plus a decimal point that was read as a space between two amounts; no digit is guessed.
 */
function joinSplitNumbers(text: string): string {
  return text
    // "90.00 0 00 56.70": a lost decimal point between two amounts ("0.00"). Repeated for runs.
    .replace(/(\d\.\d{2}\s+)(\d{1,6}) (\d{2})(?=\s+[\d,]*\d\.\d{2}(?:\s|$))/g, '$1$2.$3')
    // "5,550 00" at the end of a row: nothing is printed as "00" by itself.
    .replace(/(\d) 00$/, '$1.00')
    .replace(/(\d),\s+(\d{3})(?!\d)/g, '$1,$2')
    .replace(/(\d)\s*\.\s+(\d{2})(?![\d.])/g, '$1.$2')
    .replace(/(\d)\s+\.(\d{2})(?![\d.])/g, '$1.$2');
}

/**
 * Undoes a separator read as another one, where the digits around it leave one reading only:
 * "320,00" is 320.00 (a thousands group has three digits), "1/427.00" and "1.427.00" are 1,427.00.
 */
function repairSeparators(text: string): string {
  if (/^\d{1,3}(?:[./]\d{3})+\.\d{2}$/.test(text)) return `${text.slice(0, -3).replace(/[./]/g, ',')}${text.slice(-3)}`;
  return text.replace(/^(\d{1,3}(?:,\d{2,3})*,\d{3}|\d+),(\d{2})$/, '$1.$2');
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
  text = repairSeparators(text);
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

/** A quantity with its decimal comma or a stray point: "0,7000" and "0.2.000" are 0.7000 and 0.2000. */
function repairedQuantity(token: string): string | null {
  const parts = /^(\d{1,3})[.,](\d{0,4})[.,]?(\d{0,4})$/.exec(token);
  if (!parts) return null;
  const decimals = `${parts[2] ?? ''}${parts[3] ?? ''}`;
  return decimals.length === 4 ? `${parts[1] ?? ''}.${decimals}` : null;
}

/**
 * A row of numbers whose columns are certain, a quantity with four decimals and then a price, with
 * the decimal points put back that were not read: "0,7000 220.00 0 00 154 00". An amount is put
 * together only when quantity × price confirms it, before or after the discount; "3 90" for 303.96
 * stays as it was read.
 */
function repairCountedRow(text: string): string {
  const tokens = text.split(/\s+/).filter((token) => token.length > 0);
  const at = tokens.findIndex((token, index) => repairedQuantity(token) !== null && isDecimalAmount(tokens[index + 1] ?? ''));
  const quantity = readNumber(repairedQuantity(tokens[at] ?? '') ?? '');
  const price = readNumber(tokens[at + 1] ?? '');
  if (at < 0 || !quantity || !price || price.minor === null) return text;
  const product = Math.round((quantity.scaled * price.minor) / QUANTITY_SCALE);

  const rest = tokens.slice(at + 2);
  const isPair = (index: number) => /^\d{1,6}$/.test(rest[index] ?? '') && /^\d{2}$/.test(rest[index + 1] ?? '');
  const columns: string[] = [];
  let index = 0;
  let discount = 0;
  if (rest.length > 2 && isPair(0)) {
    columns.push(`${rest[0] ?? ''}.${rest[1] ?? ''}`);
    index = 2;
  } else if (isDecimalAmount(rest[0] ?? '')) {
    columns.push(rest[0] ?? '');
    index = 1;
  }
  discount = readNumber(columns[0] ?? '')?.minor ?? 0;
  if (rest.length === index + 2 && isPair(index)) {
    const amount = readNumber(`${rest[index] ?? ''}.${rest[index + 1] ?? ''}`)?.minor ?? null;
    const isConfirmed = amount === product || amount === product - discount;
    // Otherwise digits are missing between the two; "?" keeps them from being taken for an amount.
    columns.push(`${rest[index] ?? ''}${isConfirmed ? '.' : '?'}${rest[index + 1] ?? ''}`);
    index += 2;
  }
  return [...tokens.slice(0, at), repairedQuantity(tokens[at] ?? '') ?? '', tokens[at + 1] ?? '', ...columns, ...rest.slice(index)].join(' ');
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
  /** The last number is quantity × unit price, because the printed amount could not be read. */
  readonly suggested?: true;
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

/**
 * How far quantity × unit price may be from the amount without a misread. A scale's weight printed
 * to two decimals ("0.51" for 0.505 kg) is itself rounded, by up to half a hundredth of the price.
 */
function weighedRounding(quantity: NumberToken, unitPrice: NumberToken): number {
  if (quantity.scaled % QUANTITY_SCALE === 0) return 0;
  if (quantity.decimals !== 2) return WEIGHED_ROUNDING_MINOR;
  return Math.ceil(Math.abs(unitPrice.minor ?? 0) / 200) + WEIGHED_ROUNDING_MINOR;
}

type ProductMatch = 'exact' | 'close' | 'none';

/** Compares quantity × unit price with the line total, in integers. */
function matchProduct(quantity: NumberToken, unitPrice: NumberToken, total: NumberToken): ProductMatch {
  if (unitPrice.minor === null || total.minor === null || quantity.negative) return 'none';
  const difference = Math.abs(Math.round((quantity.scaled * Math.abs(unitPrice.minor)) / QUANTITY_SCALE) - Math.abs(total.minor));
  const allowed = weighedRounding(quantity, unitPrice);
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

/**
 * A name's tokens without the serial and article code printed before it, and without the unit
 * column after it. The codes are recognised by their own shape, because the header that names the
 * columns is often misread. "7 Up" keeps its number: only a code after it makes it a serial.
 */
function withoutCodes(tokens: readonly string[]): readonly string[] {
  const isCode = (token: string | undefined): boolean =>
    token !== undefined && (ARTICLE_CODE_TOKEN.test(token) || (CODE_TOKEN.test(token) && (/^[A-Za-z]/.test(token) || token.replace(/\D/g, '').length >= 5)));
  const start = isCode(tokens[0]) ? 1 : SERIAL_TOKEN.test(tokens[0] ?? '') && isCode(tokens[1]) ? 2 : 0;
  const rest = tokens.slice(start);
  if (start === 0 || !hasLetters(rest.join(' '))) return tokens;
  const last = rest[rest.length - 1] ?? '';
  if (rest.length > 1 && last === 'EA') return rest.slice(0, -1);
  return GLUED_UNIT.test(last) ? [...rest.slice(0, -1), last.replace(GLUED_UNIT, '$1')] : rest;
}

interface ItemNumbers {
  readonly consumed: number;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  readonly needsReview: boolean;
  readonly discountMinor?: number;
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
  if (candidate.minor === 0 && totalMinor !== 0) {
    // "0.00" beside an amount is an empty discount column; nothing costs nothing.
    return { consumed: 2, quantity: null, unitPriceMinor: null, needsReview: true };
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

/**
 * Quantity, price, discount and amount in the last four numbers, told by their shape alone: three
 * or four decimals can only be a quantity. "1.00" is one too under a header that names the discount.
 */
function hasCertainColumns(numbers: readonly NumberToken[], hasDiscountColumn: boolean): boolean {
  const [quantity, price, discount, amount] = numbers.slice(-4);
  return (
    amount !== undefined &&
    quantity !== undefined && quantity.decimals >= (hasDiscountColumn ? 2 : 3) && quantity.scaled > 0 && quantity.scaled <= MAX_QUANTITY_SCALED && !quantity.negative &&
    price !== undefined && price.minor !== null && price.minor > 0 &&
    discount !== undefined && discount.minor !== null && discount.minor >= 0 && discount.decimals === 2
  );
}

/**
 * A quantity printed with four decimals whose point was not read: "10000" for 1.0000. Taken as one
 * only when quantity × the price after it is exactly the amount; otherwise null.
 */
function quantityWithLostPoint(numbers: readonly NumberToken[], fromEnd: 3 | 4): NumberToken | null {
  const quantity = numbers[numbers.length - fromEnd];
  const price = numbers[numbers.length - fromEnd + 1];
  const amount = numbers[numbers.length - 1];
  if (!quantity || quantity.negative || quantity.decimals !== 0 || quantity.scaled < 10_000 * QUANTITY_SCALE) return null;
  if (!price || price.minor === null || price.minor <= 0 || price.decimals !== 2 || !amount || amount.minor === null) return null;
  const repaired: NumberToken = { minor: null, scaled: quantity.scaled / QUANTITY_SCALE, decimals: 4, negative: false };
  return Math.round((repaired.scaled * price.minor) / QUANTITY_SCALE) === amount.minor ? repaired : null;
}

function readColumns(read: readonly NumberToken[], totalMinor: number, hasDiscountColumn: boolean): ItemNumbers {
  const four = quantityWithLostPoint(read, 4);
  const three = four === null ? quantityWithLostPoint(read, 3) : null;
  const at = read.length - (four ? 4 : 3);
  const repaired = four ?? three;
  const numbers = repaired === null ? read : read.map((value, index) => (index === at ? repaired : value));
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
    [total.minor, total.minor + middle.minor].some(
      (amount) => Math.abs(amount - Math.round((first.scaled * (outer.minor ?? 0)) / QUANTITY_SCALE)) <= (first.decimals === 2 ? weighedRounding(first, outer) : 0),
    )
  ) {
    const gross = Math.abs(total.minor - Math.round((first.scaled * outer.minor) / QUANTITY_SCALE)) <= (first.decimals === 2 ? weighedRounding(first, outer) : 0);
    const discount = gross && middle.minor > 0 && middle.minor < total.minor ? { discountMinor: middle.minor } : {};
    return { consumed: 4, quantity: quantityValue(first), unitPriceMinor: outer.minor, needsReview: false, ...discount };
  }

  const multiplies = productMatches(outer, middle, total) || productMatches(middle, outer, total);
  // A serial number and a code before the columns are numbers too, so this comes before counting them.
  if (!multiplies && first && hasCertainColumns(numbers, false)) {
    return { consumed: 4, quantity: quantityValue(first), unitPriceMinor: outer.minor, needsReview: true };
  }
  // No receipt prints six columns of numbers: decimal points were read as spaces.
  if (!multiplies && numbers.length >= 6) return { consumed: numbers.length, quantity: null, unitPriceMinor: null, needsReview: true };
  if (multiplies) {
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
  // The same four columns when they do not work out: one number was misread, so the line is kept
  // and marked.
  if (first && hasCertainColumns(numbers, hasDiscountColumn)) {
    return { consumed: 4, quantity: quantityValue(first), unitPriceMinor: outer.minor, needsReview: true };
  }
  if (looksLikeQuantity(outer) && middle.minor !== null && middle.decimals === 2) {
    // Three columns are present but do not multiply out: one of them was misread.
    return { consumed: 3, quantity: quantityValue(outer), unitPriceMinor: Math.abs(middle.minor), needsReview: true };
  }
  return readPair(middle, totalMinor);
}

/** Reads one row as a purchased item. Returns null when the row does not end in an amount. */
function readItem(tail: RowTail, hasDiscountColumn: boolean, nameOverride?: readonly string[], dropSerial = false): ParsedItem | null {
  const values = tail.numbers.map((entry) => entry.value);
  const totalMinor = values[values.length - 1]?.minor;
  if (totalMinor === null || totalMinor === undefined) return null;

  const columns = readColumns(values, totalMinor, hasDiscountColumn);
  let nameTokens = nameOverride ?? tokensBefore(tail, columns.consumed);
  if (dropSerial && nameTokens.length > 1 && /^\d{1,3}[.)]?$/.test(nameTokens[0] ?? '')) {
    nameTokens = nameTokens.slice(1);
  }
  const name = cleanName(withoutCodes(nameTokens));
  if (!hasLetters(name)) return null;
  // More digits than letters: numbers of a damaged line ended up in the name.
  const digitsInName = (name.match(/\d/g) ?? []).length > (name.match(/\p{L}/gu) ?? []).length;
  return {
    name,
    quantity: columns.quantity,
    unitPriceMinor: columns.unitPriceMinor,
    totalMinor,
    needsReview: columns.needsReview || digitsInName || tail.suggested === true,
    ...(tail.suggested ? { totalSuggested: true as const } : {}),
    ...(columns.discountMinor !== undefined && !tail.suggested ? { discountMinor: columns.discountMinor } : {}),
  };
}

/** What can be made out in a row that was not read as an item, for the user to complete. */
export interface UnreadRowParts {
  readonly name: string;
  readonly quantity: number | null;
  readonly unitPriceMinor: number | null;
  /** The last amount in the row, or null when none could be read. */
  readonly totalMinor: number | null;
}

/** Separates the name from the numbers of an unread row. The numbers are a starting point only. */
export function splitUnreadRow(text: string): UnreadRowParts {
  const tail = splitTail(repairCountedRow(text));
  const item = readItem(tail, false);
  if (item) return { name: item.name, quantity: item.quantity, unitPriceMinor: item.unitPriceMinor, totalMinor: item.totalMinor };
  const name = cleanName(withoutCodes(tail.tokens.filter((token) => readNumber(token) === null)));
  return { name: hasLetters(name) ? name : '', quantity: null, unitPriceMinor: null, totalMinor: lastAmount(tail) };
}

/** An amount too damaged to read: "61?.00", "135 6", ",12.0l", "$4.00", "SI >". */
function looksLikeDamagedAmount(tokens: readonly string[]): boolean {
  const text = tokens.join('');
  // Whole numbers only: the amount is printed with two decimals, so its point and perhaps a digit was lost.
  if (tokens.length >= 1 && tokens.length <= 3 && tokens.every((token) => /^\d{1,6}$/.test(token))) return true;
  if (tokens.length === 1 && /^\$[\d.,]+$/.test(text)) return true;
  if (tokens.every((token) => readNumber(token) !== null)) return false;
  // So faint that no digit was read: a few marks, not a word.
  if (tokens.length <= 2 && text.length <= 4 && !/\d/.test(text) && !UNIT_WORD.test(text)) return true;
  return tokens.length <= 2 && text.length <= 12 && (text.match(/\d/g) ?? []).length >= 1 && !UNIT_WORD.test(text);
}

/**
 * The row of a weighed or counted line whose amount could not be read, with quantity × unit price
 * in its place: "1.0000 612.00 0.00 6l?.00", or the same with nothing after the discount. The same
 * for an amount that lost its decimal point ("61200"), when the product says exactly that. Only for
 * a quantity printed with three or four decimals followed by a price and a discount, where the
 * columns cannot be mistaken. Null when the row is anything else.
 */
function suggestAmount(tail: RowTail, hasDiscountColumn: boolean): RowTail | null {
  const start = tail.tokens.findIndex((token, index) => {
    const values = tail.tokens.slice(index, index + 3).map(readNumber);
    const [quantity, price, discount] = values;
    return (
      values.length === 3 &&
      !!quantity && quantity.decimals >= 3 && quantity.scaled > 0 && !quantity.negative &&
      !!price && price.decimals === 2 && (price.minor ?? 0) > 0 &&
      !!discount && discount.decimals === 2 && (discount.minor ?? -1) >= 0
    );
  });
  if (start < 0) return null;
  const rest = tail.tokens.slice(start + 3);
  const numbers = tail.tokens.slice(start, start + 3).flatMap((token, offset) => {
    const value = readNumber(token);
    return value ? [{ value, tokenIndex: start + offset }] : [];
  });
  const [quantity, price, discount] = numbers;
  if (!quantity || !discount || price?.value.minor === null || price?.value.minor === undefined) return null;
  // Without a discount column the third number is the amount itself, perhaps misread.
  if (!hasDiscountColumn && (discount.value.minor !== 0 || rest.length === 0)) return null;
  const minor = Math.round((quantity.value.scaled * price.value.minor) / QUANTITY_SCALE);
  const [only] = rest;
  const read = rest.length === 1 && only !== undefined ? readNumber(only) : null;
  // A shop that prints whole amounts: "50" for 50.00 is read, not damaged.
  if (read !== null && read.minor === minor) return null;
  if (rest.length > 0 && !looksLikeDamagedAmount(rest)) return null;
  const amount: PositionedNumber = { value: { minor, scaled: minor * (QUANTITY_SCALE / 100), decimals: 2, negative: false }, tokenIndex: start + 3 };
  return { tokens: [...tail.tokens.slice(0, start + 3), ''], numbers: [...numbers, amount], suggested: true };
}

/**
 * True when a name plainly goes on in the next row: it stops at a joining word or sign
 * ("REGISTRATION FOR", "Ink Stick >"), or the next row is only a size ("5ml").
 */
function continuesName(name: string, next: string): boolean {
  if (/^\d+(?:\.\d+)?\s*(?:ml|l|ltr|g|gm|kg|pcs?|pack)$/i.test(next.trim())) return true;
  return /(?:\b(?:for|of|and|with|the)|[&>+,(/])$/i.test(name) && hasLetters(next);
}

/** True when only a serial number or product code stands before the row's numbers. */
function hasOnlyCodeBeforeNumbers(tail: RowTail, hasDiscountColumn: boolean): boolean {
  const values = tail.numbers.map((entry) => entry.value);
  const totalMinor = values[values.length - 1]?.minor;
  if (totalMinor === null || totalMinor === undefined || values.length < 2) return false;
  const before = tokensBefore(tail, readColumns(values, totalMinor, hasDiscountColumn).consumed);
  // A serial number too faint to read is only a mark: "_ 30002 0.1900 148.00 0.00 28.12".
  return before.every((token) => !/[\p{L}\p{N}]/u.test(token) || SERIAL_TOKEN.test(token) || CODE_TOKEN.test(token.replace(/^\W+/, '')));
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
  if (SUBTOTAL_ROW.test(text) || AMOUNT_LABEL_ROW.test(text)) return 'subtotal';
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

/**
 * Corrects a line that lost its amount, so the number before it was taken instead: the unit price
 * ("0.355 145.00" over "MRP= 145.00") or the discount ("2.0000 35.00 0.00"). The amount becomes
 * quantity × the printed retail price. It is always marked, as is any amount of zero.
 */
function correctShiftedAmount(item: ParsedItem, retailMinor: number | null): ParsedItem {
  const isPrice = retailMinor !== null && item.totalMinor === retailMinor && item.quantity !== 1 && item.unitPriceMinor !== retailMinor;
  if (item.totalMinor !== 0 && !isPrice) return item;
  const price = retailMinor ?? item.unitPriceMinor;
  if (item.quantity === null || price === null || price <= 0) return { ...item, needsReview: true };
  const scaled = Math.round(item.quantity * QUANTITY_SCALE);
  return { ...item, unitPriceMinor: price, totalMinor: Math.round((scaled * price) / QUANTITY_SCALE), needsReview: true, totalSuggested: true };
}

/** A row that holds only column names, above the row that was recognised as the table header. */
function isHeaderPart(text: string): boolean {
  if (/\d/.test(text) || text.trim().length === 0) return false;
  return SERIAL_COLUMN.test(text) || text.split(/\s+/).every((word) => /^\W*(article|code|description|particulars?|items?|um|uom|unit|name|product)\W*$/i.test(word));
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

/** A row's text as a shop name, or null when it is an address, a code or another meta line. */
function shopNameOf(text: string): string | null {
  const name = cleanName([text]);
  const letters = (name.match(/\p{L}/gu) ?? []).length;
  const alphanumeric = (name.match(/[\p{L}\p{N}]/gu) ?? []).length;
  return letters >= 3 && !META_ROW.test(name) && letters / alphanumeric >= 0.5 ? name : null;
}

/** "Tulip Bazar Cash Memo": the shop's own title over the bill. */
const TITLED_SHOP = /^(.{3,60}?)\s+(?:cash\s*memo|tax\s*invoice|sales?\s*(?:receipt|invoice))\b[\s\W]*$/i;
/** "Thank you for shopping at TULIP MART". */
const THANKED_SHOP = /\bshopping\s+(?:at|with|in)\s+(.{3,60})$/i;
/** What the second row of a two-row logo is made of: "TULIP" over "FAMILY MART". */
const LOGO_SECOND_ROW = /\b(mart|bazaa?r|stores?|shop|shopping|super\s*(?:shop|market|store)|market|foods?|bakery|pharmacy|fashion|mall)\W*$/i;

function similar(a: string, b: string): boolean {
  const [left, right] = [a, b].map((text) => text.toLowerCase().replace(/[^a-z0-9]/g, '')) as [string, string];
  return editDistance(left, right) <= Math.max(left.length, right.length) / 3;
}

function findMerchant(rows: readonly ReceiptRow[], limit: number): string | null {
  const header = rows.slice(0, limit);
  for (const row of header) {
    const title = shopNameOf(TITLED_SHOP.exec(row.text)?.[1] ?? '');
    if (title !== null) return title;
  }
  const at = header.findIndex((row) => shopNameOf(row.text) !== null);
  if (at < 0) {
    const wordy = header.map((row) => cleanName([row.text])).find((name) => (name.match(/\p{L}/gu) ?? []).length >= 3);
    return wordy ?? null;
  }
  const first = shopNameOf(header[at]?.text ?? '') ?? '';
  const below = shopNameOf(header[at + 1]?.text ?? '');
  const isLogo = !/\s/.test(first) && below !== null && !LOGO_SECOND_ROW.test(first) && LOGO_SECOND_ROW.test(below);
  const nextText = cleanName([header[at + 1]?.text ?? '']);
  const isJoined = /&$/.test(first) || /^&/.test((header[at + 1]?.text ?? '').trim());
  const read = isLogo ? `${first} ${below}` : isJoined && nextText.length > 0 ? `${first} ${nextText}` : first;
  // The name printed again at the bottom is plain type where the top is often a drawn logo. It is
  // used only when it is clearly the same name.
  for (const row of rows.slice(limit)) {
    const thanked = shopNameOf(THANKED_SHOP.exec(row.text)?.[1] ?? '');
    // The bottom can be damaged as well: it must end in a word that shops' names end in.
    if (thanked !== null && LOGO_SECOND_ROW.test(thanked) && similar(thanked, read)) return thanked;
  }
  return read;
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
/** This many letters that no receipt prints, and no fewer than its plain ones, make a name unreadable. */
const MIN_MISREAD_LETTERS = 2;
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
  if (misreadLetters(name) >= Math.max(MIN_MISREAD_LETTERS, letters)) return true;
  if (letters < MIN_LETTERS_TO_JUDGE) return false;
  const vowels = (name.match(VOWELS) ?? []).length;
  if (vowels / letters < MAX_VOWEL_SHARE) return true;
  return name.split(/\s+/).filter((word) => BROKEN_WORD.test(word)).length >= 2;
}

const SUMMARY_KINDS: ReadonlySet<RowKind> = new Set(['count', 'subtotal', 'rounding', 'tax', 'total_strong', 'total_bare']);

/** How far a damaged "Sub-Total" label may be from the word and still be taken for it. */
const DAMAGED_SUBTOTAL_DISTANCE = 3;
const DAMAGED_SUM_LABEL_DISTANCE = 5;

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
  // An amount that is also the sum of the lines above it needs less of its label to be read.
  const above = parsed.items.slice(0, -1).reduce((sum, line) => sum + line.totalMinor, 0);
  const isSum = Math.abs(above - item.totalMinor) <= LINE_PRODUCT_TOLERANCE_MINOR;
  if (editDistance(label, 'subtotal') > (isSum ? DAMAGED_SUM_LABEL_DISTANCE : DAMAGED_SUBTOTAL_DISTANCE)) return null;
  const check = reconcileReceipt({ ...parsed, itemTotalsMinor: [], subtotalMinor: item.totalMinor });
  return check.total.status === 'matched' ? (from[0] ?? null) : null;
}

/**
 * On curved paper every amount at the right edge can land one row above its label, the subtotal's
 * even on the last "Act. MRP" row. The labels and the amounts are then still in the same order.
 * They are paired that way only when the result adds up and the reading row by row does not.
 */
function pairTotalsInOrder(rows: readonly ReceiptRow[], parsed: ParsedReceipt): ParsedReceipt {
  const check = (values: Pick<ParsedReceipt, 'subtotalMinor' | 'taxMinor' | 'discountMinor' | 'roundingMinor' | 'totalMinor'>) =>
    reconcileReceipt({ ...values, itemTotalsMinor: [] }).total.status === 'matched';
  if (check(parsed)) return parsed;
  const labels = rows.map((row) => repairLabel(row.text));
  const start = labels.findIndex((label) => SUBTOTAL_ROW.test(label));
  const above = rows[start - 1]?.text ?? '';
  const aboveTail = splitTail(above);
  const startsAbove = MRP_REFERENCE.test(above) ? aboveTail.numbers.length >= 1 && above.includes(' ') : isNumbersOnly(aboveTail) && aboveTail.numbers.length === 1;
  if (start < 1 || !startsAbove || !endsInDecimalAmount(aboveTail)) return parsed;

  const kinds: RowKind[] = [];
  const amounts: number[] = [lastAmount(aboveTail) ?? 0];
  for (let index = start; index < rows.length; index++) {
    const tail = splitTail(rows[index]?.text ?? '');
    const kind = classify(labels[index] ?? '', tail);
    if (kind !== 'other') kinds.push(kind);
    const amount = lastAmount(tail);
    if (amount !== null) amounts.push(amount);
    if (kind === 'total_strong') break;
  }
  const valueOf = (kind: RowKind): number | null => {
    const at = kinds.indexOf(kind);
    return at < 0 ? null : (amounts[at] ?? null);
  };
  const paired = {
    subtotalMinor: valueOf('subtotal'),
    discountMinor: valueOf('discount'),
    taxMinor: valueOf('tax'),
    roundingMinor: valueOf('rounding'),
    totalMinor: valueOf('total_strong'),
  };
  if (!check(paired)) return parsed;
  const unread = parsed.unreadRowIndexes.flatMap((row, index) => (row === start - 1 ? [] : [index]));
  return {
    ...parsed,
    ...paired,
    unreadRows: unread.map((index) => parsed.unreadRows[index] ?? ''),
    unreadRowIndexes: unread.map((index) => parsed.unreadRowIndexes[index] ?? 0),
  };
}

function fromCardSlip(slip: CardSlip, receiptDate: string | null): ParsedReceipt {
  return {
    kind: 'card_slip',
    merchant: slip.merchant,
    receiptDate,
    items: [],
    subtotalMinor: null,
    taxMinor: null,
    discountMinor: null,
    roundingMinor: null,
    totalMinor: slip.amount?.minor ?? null,
    totalNeedsReview: slip.amount !== null && !slip.amount.certain,
    unreadRows: [],
    unreadRowIndexes: [],
    itemRows: [],
    otherScriptRows: 0,
  };
}

/**
 * Keeps the discounts found on the lines only when the receipt's own discount bears them out. The
 * third of four columns can also be VAT, which is not off the price.
 */
function withLineDiscounts(items: readonly ParsedItem[], discountMinor: number | null, hasDiscountColumn: boolean): readonly ParsedItem[] {
  const sum = items.reduce((total, item) => total + (item.discountMinor ?? 0), 0);
  if (sum === 0 || (discountMinor !== null && (sum === discountMinor || (hasDiscountColumn && sum < discountMinor)))) return items;
  return items.map(({ discountMinor: _unproven, ...item }) => item);
}

export function parseReceipt(rows: readonly ReceiptRow[], options: ParseReceiptOptions): ParsedReceipt {
  const slip = rows.some((row) => isTableHeader(row.text)) ? null : readCardSlip(rows, (row) => shopNameOf(row.text));
  if (slip) return fromCardSlip(slip, findDate(rows, options.today));
  const parsed = readReceipt(rows, options, null);
  const subtotalRow = findDamagedSubtotal(parsed);
  return pairTotalsInOrder(rows, subtotalRow === null ? parsed : readReceipt(rows, options, subtotalRow));
}

/** `subtotalRow`: a row known to be the subtotal although its label does not say so. */
function readReceipt(rows: readonly ReceiptRow[], options: ParseReceiptOptions, subtotalRow: number | null): ParsedReceipt {
  const hasDiscountColumn = rows.some((row) => isTableHeader(row.text) && /\bdis(c(ount)?)?\b/i.test(row.text));
  const tails = rows.map((row) => {
    const tail = splitTail(repairCountedRow(row.text));
    return suggestAmount(tail, hasDiscountColumn) ?? tail;
  });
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
  let headerTop = headerIndex;
  while (headerTop > 0 && headerIndex - headerTop < 2 && isHeaderPart(rows[headerTop - 1]?.text ?? '')) headerTop -= 1;
  const aboveHeader = headerIndex > 0 ? rows.slice(Math.min(headerTop, headerIndex - 1), headerIndex).map((row) => row.text).join(' ') : '';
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
  const unreadRowIndexes: number[] = [];
  let otherScriptRows = 0;
  /** A numbers row whose amount was read on the next row, by that next row's index. */
  const joinedTo = new Map<number, number>();
  const pushItem = (read: ParsedItem, rowsRead: number[]) => {
    const from = rowsRead.flatMap((row) => [...(joinedTo.has(row) ? [joinedTo.get(row) ?? row] : []), row]);
    const below = rows[(from[from.length - 1] ?? 0) + 1]?.text ?? '';
    const item = correctShiftedAmount(read, MRP_REFERENCE.test(below) ? lastAmount(splitTail(below)) : null);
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

    if (tail.suggested && nextTail && isNumbersOnly(nextTail) && nextTail.numbers.length === 1 && endsInDecimalAmount(nextTail)) {
      // The amount was not missing: it landed on a row of its own just below.
      const whole = splitTail(`${row.text} ${rows[index + 1]?.text ?? ''}`);
      if (hasCertainColumns(whole.numbers.map((entry) => entry.value), hasDiscountColumn)) {
        tails[index + 1] = whole;
        joinedTo.set(index + 1, index);
        continue;
      }
    }

    if (tail.suggested && rows[index + 1] && index + 1 < itemsEnd && /^\d[\d.,\s]{1,11}$/.test((rows[index + 1]?.text ?? '').trim())) {
      // The other photo's reading of the same faint amount, on a row of its own above the name.
      tails[index + 1] = tail;
      joinedTo.set(index + 1, index);
      continue;
    }

    if (named && nextIsNumbers && nextTail && !endsInDecimalAmount(tail)) {
      // Two-line layout: the name on one row, quantity, price and amount on the next.
      const combined = readItem(nextTail, hasDiscountColumn, nameColumn(row.text, true));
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
      (endsInDecimalAmount(tail) || hasCertainColumns(tail.numbers.map((entry) => entry.value), hasDiscountColumn)) &&
      hasOnlyCodeBeforeNumbers(tail, hasDiscountColumn) &&
      hasLetters(nextRow.text) &&
      !endsInDecimalAmount(nextTail) &&
      !MRP_REFERENCE.test(nextRow.text)
    ) {
      // Numbers first, name below: "1 A151891206 1.0000 25.00 0.00 25.00", then the name.
      // The serial is on the numbers row, so a leading number in the name ("7 Up") is kept.
      const combined = readItem(tail, hasDiscountColumn, nameColumn(nextRow.text, false));
      if (combined) {
        pushItem(combined, [index, index + 1]);
        index += 1;
        continue;
      }
    }

    const item = readItem(tail, hasDiscountColumn, undefined, stripSerial);
    if (item && nextRow && nextTail && kinds[index] !== 'discount' && !endsInDecimalAmount(nextTail) && continuesName(item.name, nextRow.text)) {
      pushItem({ ...item, name: cleanName([item.name, nextRow.text]) }, [index, index + 1]);
      index += 1;
      continue;
    }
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
      unreadRowIndexes.push(index);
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

  /** The last row whose amount already belongs to a label. */
  let usedRow = itemRows[itemRows.length - 1]?.at(-1) ?? -1;
  const isSumLine = (index: number) => /\btotal\b/i.test(labels[index] ?? '');

  for (let index = itemsEnd; index < rows.length; index++) {
    const labelIndex = index;
    const tail = tails[index];
    const kind = kinds[index] ?? 'other';
    if (!tail) continue;
    const labelled = kind !== 'other' && kind !== 'count' && kind !== 'payment';
    let amount = (labelled ? spacedAmount(tail) : null) ?? lastAmount(tail);
    const above = index - 1 > usedRow ? tails[index - 1] : undefined;
    const orphan = above && isNumbersOnly(above) && above.numbers.length === 1 && endsInDecimalAmount(above) ? lastAmount(above) : null;
    const itemsSum = items.reduce((sum, item) => sum + item.totalMinor, 0);
    const nextTail = tails[index + 1];
    const nextIsAmount = nextTail !== undefined && isNumbersOnly(nextTail) && nextTail.numbers.length === 1;
    if (amount === null && labelled && orphan !== null && (!nextIsAmount || (kind === 'subtotal' && Math.abs(orphan - itemsSum) <= LINE_PRODUCT_TOLERANCE_MINOR))) {
      // On curved paper the amount at the right edge can land a row above its label.
      amount = orphan;
      const listed = unreadRowIndexes.indexOf(index - 1);
      if (listed >= 0) {
        unreadRowIndexes.splice(listed, 1);
        unreadRows.splice(listed, 1);
      }
    }
    if (amount === null && labelled) {
      if (nextTail && isNumbersOnly(nextTail) && nextTail.numbers.length === 1) {
        amount = lastAmount(nextTail);
        if (amount !== null) index += 1;
      }
    }
    if (amount !== null) usedRow = index;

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

  // "Amount : 1,650.00" with no other total is the amount to pay.
  if (totalMinor === null && subtotalMinor !== null && !labels.some((label) => SUBTOTAL_ROW.test(label))) {
    totalMinor = labels.some((label) => AMOUNT_LABEL_ROW.test(label)) ? subtotalMinor : null;
  }

  // No line costs more than everything together. Where no unit price confirms such an amount, a
  // product code may have been taken for it.
  const most = Math.max(subtotalMinor ?? 0, totalMinor ?? 0);
  const checkedItems = items.map((item) => (most > 0 && item.unitPriceMinor === null && item.totalMinor > most + LINE_PRODUCT_TOLERANCE_MINOR ? { ...item, needsReview: true } : item));

  return {
    kind: 'receipt',
    merchant: findMerchant(rows, headerIndex >= 0 ? headerTop : itemsStart),
    receiptDate: findDate(rows, options.today),
    items: withLineDiscounts(checkedItems, discountMinor, hasDiscountColumn),
    subtotalMinor,
    taxMinor,
    discountMinor,
    roundingMinor,
    totalMinor,
    totalNeedsReview: false,
    unreadRows,
    unreadRowIndexes,
    itemRows,
    otherScriptRows,
  };
}
