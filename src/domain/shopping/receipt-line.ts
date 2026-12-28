import { lineKey, lineTokens } from '@/domain/lines/normalize';
import { toAsciiDigits } from '@/domain/money/money';

import { MAX_AMOUNT_BASE, parseItemAmount, type ItemAmount, type ItemUnit } from './amount';
import { builtinByName } from './item-list';
import { itemNameKey } from './item-name';
import { closeSpelling, stem } from './similar';

/**
 * What a printed receipt line says about an item (D-224 to D-226): which names to look it up by, a
 * guess to ask about, and the amount bought when the line makes it clear. Pure; nothing here decides
 * a match by itself except an exact name.
 */

/** A shop's own code: at least this many lines, and this share of them, start with it. */
const CODE_MIN_LINES = 3;
const CODE_MIN_SHARE = 1 / 3;

/** The code a shop puts in front of its own goods ("AFM Onion", "AFM Carrot"), or null. */
export function shopCode(names: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const name of names) {
    const [first, second] = lineTokens(name);
    if (first !== undefined && second !== undefined && /^[a-z]{2,5}$/.test(first)) counts.set(first, (counts.get(first) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  if (top === undefined || top[1] < CODE_MIN_LINES || top[1] < names.length * CODE_MIN_SHARE) return null;
  // Three kinds of egg on one receipt do not make "egg" a code.
  return builtinByName(top[0]) === null ? top[0] : null;
}

export interface LineNames {
  /** The key an answer about this line is remembered by. Null when the line has no words. */
  readonly key: string | null;
  /** Keys to look for among item names, most literal first. */
  readonly exact: readonly string[];
  /** The words left for a guess. */
  readonly words: readonly string[];
}

export function lineNames(name: string, code: string | null): LineNames {
  const tokens = lineTokens(name);
  const words = code !== null && tokens[0] === code ? tokens.slice(1) : tokens;
  const exact = [itemNameKey(name), lineKey(name), words.join(' ')].filter((key): key is string => key !== null && key.length > 0);
  return { key: lineKey(name), exact: [...new Set(exact)], words };
}

export interface GuessCandidate<T> {
  readonly value: T;
  readonly kind: string | null;
  readonly names: readonly string[];
}

/** Letters a scan mixes up, folded to one of them: "onlon" and "on1on" are "onion". */
const MISREAD: Readonly<Record<string, string>> = { '1': 'i', l: 'i', '0': 'o', '5': 's', '8': 'b' };

function foldMisread(word: string): string {
  return word.replace(/[1l058]/g, (char) => MISREAD[char] ?? char);
}

/** Cheap first look: most words of a line start differently from an item's name. */
function startsAlike(a: string, b: string): boolean {
  const [left, right] = [a.charAt(0), b.charAt(0)];
  return left === right || (MISREAD[left] ?? left) === (MISREAD[right] ?? right);
}

/** The same word, plural or not, or one a scan can print that way. Short words must be the same. */
function sameReading(a: string, b: string): boolean {
  if (!startsAlike(a, b)) return false;
  const [left, right] = [stem(a), stem(b)];
  return left === right || (Math.min(left.length, right.length) >= 4 && foldMisread(left) === foldMisread(right));
}

function sameWord(a: string, b: string): boolean {
  if (sameReading(a, b)) return true;
  if (a[0] !== b[0]) return false;
  const [left, right] = [stem(a), stem(b)];
  return Math.min(left.length, right.length) >= 6 && closeSpelling(left, right);
}

/**
 * The item a line is probably about, only ever to ask "Is this …?". All words of one of the item's
 * names must be on the line. More words win ("mustard oil" over "oil"), then the line's own kind,
 * then the name nearest the end, where English puts the thing itself.
 */
export function guessItem<T>(words: readonly string[], kind: string | null, candidates: readonly GuessCandidate<T>[]): T | null {
  let best: { value: T; score: number } | null = null;
  for (const candidate of candidates) {
    for (const name of candidate.names) {
      const parts = name.split(' ');
      const places = parts.map((part) => words.findIndex((word) => sameWord(word, part)));
      if (places.includes(-1)) continue;
      const sameKind = kind !== null && kind === candidate.kind ? 1 : 0;
      const score = parts.length * 100 + sameKind * 50 + Math.max(...places);
      if (best === null || score > best.score) best = { value: candidate.value, score };
    }
  }
  return best === null ? null : best.value;
}

/** Words after an item's name that leave it the same item: size, colour, origin, kind, freshness. */
const DESCRIPTORS = new Set(
  ('big small medium large jumbo mini local deshi desi china chinese india indian thai imported red white yellow brown black ' +
    'fresh premium quality special regular loose live broiler sonali layer peeled average aromatic organic gala fuji shagor sagor vip pet ' +
    'দেশি দেশী বড় ছোট লাল সাদা কালো তাজা').split(' ').map((word) => word.normalize('NFKC')),
);

/**
 * Whether a guess is clear enough for "Yes to all" (D-239). After the item's name only words that
 * describe it may follow, and no word may name another kind of thing: "Egg Noodles" is not eggs, and
 * "Orange Juice" is not oranges. Anything else is still asked, one tap each.
 */
export function isClearGuess(words: readonly string[], item: Pick<GuessCandidate<unknown>, 'kind' | 'names'>, kindOf: (word: string) => string | null): boolean {
  return item.names.some((name) => {
    const places = name.split(' ').map((part) => words.findIndex((word) => sameWord(word, part)));
    if (places.includes(-1)) return false;
    const last = Math.max(...places);
    return words.every((word, index) => {
      if (places.includes(index)) return true;
      if (index > last && !DESCRIPTORS.has(word)) return false;
      const kind = kindOf(word);
      return kind === null || kind === item.kind;
    });
  });
}

/**
 * Whether a line is only another wording of an item the user already confirmed (D-306), so it need
 * not be asked again. Stricter than a clear guess, because nobody looks at it: besides the item's
 * name there may only be describing words and words of names already confirmed for this item.
 */
export function isKnownVariant(words: readonly string[], names: readonly string[], confirmedWords: ReadonlySet<string>): boolean {
  return names.some((name) => {
    const parts = name.split(' ');
    if (!parts.every((part) => words.some((word) => sameReading(word, part)))) return false;
    return words.every((word) => DESCRIPTORS.has(word) || confirmedWords.has(word) || parts.some((part) => sameReading(word, part)));
  });
}

const SIZE_UNITS: Readonly<Record<string, ItemUnit>> = {
  kg: 'kg', kgs: 'kg', g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g',
  l: 'l', lt: 'l', ltr: 'l', litre: 'l', liter: 'l', ml: 'ml',
  pc: 'piece', pcs: 'piece', p: 'piece', s: 'piece', dz: 'dozen', doz: 'dozen', dozen: 'dozen',
};
const UNIT_PATTERN = Object.keys(SIZE_UNITS).sort((a, b) => b.length - a.length).join('|');
const SIZE = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})(?![\\p{L}\\d])`, 'giu');
/** "2kg-2.99kg": how big each fish is, not how much was bought. */
const RANGE = new RegExp(`\\d+(?:\\.\\d+)?\\s*(?:${UNIT_PATTERN})?\\s*[-–]\\s*\\d+(?:\\.\\d+)?\\s*(?:${UNIT_PATTERN})(?![\\p{L}\\d])`, 'giu');
/** "4x70g" */
const MULTIPACK = /\d\s*[x×*]\s*\d/iu;
const BARE_UNIT = /(?:^|[^\p{L}\d.])(kg|pc|pcs)(?![\p{L}\d])/iu;

/** Thousandths, because a scale prints 0.3813. */
function toMilli(quantity: number): number {
  return Math.round(quantity * 1000);
}

function whole(base: number, unit: ItemUnit): ItemAmount | null {
  return base >= 1 && base <= MAX_AMOUNT_BASE ? { base, unit } : null;
}

/**
 * How much was bought, or null when the line does not make it clear; then only the date is used.
 * A printed size times the count ("Eggs 12pcs × 2" is 24), or a weighed quantity ("Onion 1.25" is
 * 1.25 kg). A whole number without a size is trusted only for things counted one by one.
 */
export function lineAmount(name: string, quantity: number | null, usualUnit: ItemUnit | null): ItemAmount | null {
  // A box of "12's" is 12s.
  const text = toAsciiDigits(name.normalize('NFKC')).replace(/(\d)\s?['’‘`]\s?s(?![\p{L}\d])/giu, '$1s');
  if (MULTIPACK.test(text)) return null;
  const plain = text.replace(RANGE, ' ');
  const sizes = [...plain.matchAll(SIZE)];
  const milli = quantity === null ? 1000 : toMilli(quantity);
  const counted = milli % 1000 === 0;
  const byWeight = usualUnit === 'kg' || usualUnit === 'g';

  if (sizes.length > 1) return null;
  const [size] = sizes;
  if (size !== undefined) {
    const amount = parseItemAmount(size[1] ?? '', SIZE_UNITS[(size[2] ?? '').toLowerCase()] ?? 'piece');
    return amount !== null && counted ? whole(amount.base * (milli / 1000), amount.unit) : null;
  }
  if (quantity === null) return null;
  const bare = BARE_UNIT.exec(plain)?.[1]?.toLowerCase() ?? null;
  // "11 kg" of fish is weighed as well; a count of it is not printed without its own unit.
  if (bare === 'kg' || (!counted && byWeight)) return whole(milli, usualUnit === 'g' && milli < 1000 ? 'g' : 'kg');
  if (!counted) return null;
  if (bare !== null) return whole(milli / 1000, 'piece');
  if (usualUnit === 'piece' || usualUnit === 'dozen') return whole(milli / 1000, 'piece');
  return usualUnit === 'pack' || usualUnit === 'bunch' ? whole(milli / 1000, usualUnit) : null;
}
