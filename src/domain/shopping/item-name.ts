import { toAsciiDigits } from '@/domain/money/money';

export const ITEM_NAME_MAX = 60;
const NAME_KEY_MAX = 120;

/**
 * The key an item name is unique by (D-217): NFKC, lower case, Bengali digits to Latin, joiners
 * dropped, punctuation to single spaces. Unlike `lineKey` it keeps every word and number, because a
 * typed "7up" or "Vitamin C" is a name, not a printed line with codes and sizes in it.
 */
export function itemNameKey(name: string): string | null {
  const key = toAsciiDigits(name.normalize('NFKC'))
    .replace(/[\u200c\u200d]/g, '')
    .toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, NAME_KEY_MAX)
    .trim();
  return key.length === 0 ? null : key;
}

/** A typed name as it is kept: single spaces, no space around it. */
export function cleanItemName(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** The letter shown when an item has neither an icon nor a photo. */
export function itemLetter(name: string): string {
  const letter = Array.from(name.normalize('NFC')).find((char) => /[\p{L}\p{N}]/u.test(char));
  return letter === undefined ? '?' : letter.toLocaleUpperCase('en');
}
