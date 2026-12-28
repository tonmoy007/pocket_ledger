import { toAsciiDigits } from '@/domain/money/money';

/**
 * Normalises a printed receipt line name for matching (D-106): NFKC, lower case, Bengali digits
 * to Latin, then sizes ("1KG", "500 gm", "12P", "10S", "x2"), codes and pack words dropped. What
 * is left is a stable key such as "teer soybean oil", shared by memory, the built-in list and the
 * learned model. The printed name itself is never changed.
 */

const UNITS = [
  'kg',
  'kgs',
  'g',
  'gm',
  'gms',
  'gram',
  'grams',
  'mg',
  'ml',
  'l',
  'lt',
  'ltr',
  'litre',
  'liter',
  'pc',
  'pcs',
  'p',
  's',
  'x',
  'dz',
  'doz',
  'dozen',
  'pkt',
  'cm',
  'mm',
  'oz',
] as const;

/** Words that say how a thing is packed, never what it is. */
const PACK_WORDS: ReadonlySet<string> = new Set([
  'pcs',
  'pc',
  'pkt',
  'packet',
  'pack',
  'btl',
  'bottle',
  'box',
  'jar',
  'can',
  'pouch',
  'ctn',
  'tin',
  'poly',
  'bag',
  'combo',
  'offer',
  'free',
  'new',
  'kg',
  'gm',
  'ml',
  'ltr',
  'কেজি',
  'গ্রাম',
  'লিটার',
  'পিস',
  'প্যাকেট',
]);

/** Number glued to a unit, or a unit glued to a number: "1kg", "500gm", "12p", "x2", "2x". */
const SIZE_TOKEN = new RegExp(`^(\\d+(?:\\.\\d+)?(?:${UNITS.join('|')})|(?:x)\\d+|\\d+x)$`);

/** Counted packs that are not in the lists above: "1pieces", "5packs". */
const COUNTED = /^(?:piece|pieces|packs|packets|litres|liters|finger|ply)$/;

/**
 * A word that a scan read with one digit in it (D-305): "0nion", "p0tato", "5alt". It is kept, or
 * different things would share one key ("afm 0nion big" and "afm p0tato big" were both "afm big").
 * A 0 between letters is always an o; any other digit stays, because it can be more than one letter.
 * Null for sizes, counts and codes, which are dropped.
 */
function misreadWord(word: string): string | null {
  const [, before, digit, after] = /^([a-z]*)(\d)([a-z]*)$/.exec(word) ?? [];
  if (before === undefined || digit === undefined || after === undefined) return null;
  // "5ooml" and "l0g" are sizes themselves.
  const size = word.replace(/^[\doil]+/, (start) => start.replace(/o/g, '0').replace(/[il]/g, '1'));
  if (SIZE_TOKEN.test(size)) return null;
  if (before === '') {
    if (!'0158'.includes(digit) || after.length < 3 || PACK_WORDS.has(after) || COUNTED.test(after)) return null;
  } else if (after === '' && (digit !== '0' || before.length < 4)) {
    return null;
  }
  return digit === '0' ? `${before}o${after}` : word;
}

export const ALIAS_KEY_MAX = 120;

/** The words of a line, normalised. Empty when nothing is left (a line of only codes and sizes). */
export function lineTokens(name: string): string[] {
  const text = toAsciiDigits(name.normalize('NFKC')).toLocaleLowerCase('en');
  // A space between a number and its unit is still one size: "500 gm", "1 l".
  const joined = text.replace(new RegExp(`(\\d)\\s+(${UNITS.join('|')})\\b`, 'g'), '$1$2');
  const words = joined.split(/[^\p{L}\p{M}\d.]+/u).map((word) => word.replace(/^\.+|\.+$/g, ''));
  return words.flatMap((printed) => {
    if (printed.length === 0 || SIZE_TOKEN.test(printed)) return [];
    const word = /\d/.test(printed) ? misreadWord(printed) : printed;
    if (word === null || PACK_WORDS.has(word)) return [];
    // Single Latin letters are leftovers of codes ("a", "b"); a single Bangla letter can be a word.
    return word.length === 1 && /[a-z]/.test(word) ? [] : [word];
  });
}

/** The key a line is remembered under. Null when the line has no words to remember it by. */
export function lineKey(name: string): string | null {
  const key = lineTokens(name).join(' ').slice(0, ALIAS_KEY_MAX).trim();
  return key.length === 0 ? null : key;
}
