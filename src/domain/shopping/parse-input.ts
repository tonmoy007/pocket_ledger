import { toAsciiDigits } from '@/domain/money/money';

import { parseItemAmount, type ItemAmount, type ItemUnit } from './amount';
import { cleanItemName } from './item-name';

/** How people write units on a list, in English, Bangla and Banglish. */
const UNIT_WORDS: Readonly<Record<string, ItemUnit>> = {
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', keji: 'kg', কেজি: 'kg', কিলো: 'kg',
  g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', গ্রাম: 'g',
  l: 'l', lt: 'l', ltr: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l', লিটার: 'l',
  ml: 'ml', মিলি: 'ml', এমএল: 'ml',
  pc: 'piece', pcs: 'piece', piece: 'piece', pieces: 'piece', ta: 'piece', ti: 'piece', পিস: 'piece', টা: 'piece', টি: 'piece',
  dozen: 'dozen', dozens: 'dozen', doz: 'dozen', dz: 'dozen', dojon: 'dozen', ডজন: 'dozen',
  hali: 'hali', halis: 'hali', হালি: 'hali',
  pack: 'pack', packs: 'pack', packet: 'pack', packets: 'pack', pkt: 'pack', প্যাকেট: 'pack',
  bunch: 'bunch', bunches: 'bunch', ati: 'bunch', আঁটি: 'bunch',
};

const NUMBER = '(\\d{1,8}(?:\\.\\d{1,3})?)';
const WORD = '([\\p{L}\\p{M}]+)';
/** "rice 5 kg", "eggs x12", "dim 12" */
const AT_END = new RegExp(`^(.+?)\\s+(?:[x×]\\s*)?${NUMBER}\\s*${WORD}?\\.?$`, 'iu');
/** "5kg rice", "12 pcs eggs" */
const AT_START = new RegExp(`^${NUMBER}\\s*${WORD}\\.?\\s+(.+)$`, 'iu');

function unitOf(word: string): ItemUnit | null {
  const key = word.normalize('NFC').toLocaleLowerCase('en');
  return Object.prototype.hasOwnProperty.call(UNIT_WORDS, key) ? (UNIT_WORDS[key] ?? null) : null;
}

export interface ParsedInput {
  readonly name: string;
  /** A number and its unit; `unit` is null for a bare number, which takes the item's usual unit. */
  readonly amount: { readonly number: string; readonly unit: ItemUnit | null } | null;
}

/**
 * Splits what was typed into a name and an amount. An amount is read only at either end and only
 * when it is clear; anything else stays part of the name ("7up", "3 in 1 coffee").
 */
export function parseItemInput(text: string): ParsedInput {
  const whole = cleanItemName(text);
  const plain = toAsciiDigits(whole);
  const end = AT_END.exec(plain);
  if (end !== null) {
    const [, name = '', number = '', word] = end;
    const unit = word === undefined ? null : unitOf(word);
    if ((word === undefined || unit !== null) && /[\p{L}]/u.test(name)) return { name: whole.slice(0, name.length), amount: { number, unit } };
  }
  const start = AT_START.exec(plain);
  if (start !== null) {
    const [, number = '', word = '', name = ''] = start;
    const unit = unitOf(word);
    if (unit !== null && /[\p{L}]/u.test(name)) return { name: whole.slice(whole.length - name.length), amount: { number, unit } };
  }
  return { name: whole, amount: null };
}

/** The typed amount with the item's usual unit filled in, or null when it makes no whole amount. */
export function resolveAmount(amount: ParsedInput['amount'], usualUnit: ItemUnit | null): ItemAmount | null {
  return amount === null ? null : parseItemAmount(amount.number, amount.unit ?? usualUnit ?? 'piece');
}

/** More would not be a shopping list typed in one go. */
export const MAX_ITEMS_AT_ONCE = 30;

/**
 * "eggs 12, milk, rice 5 kg" → three items. A comma between two digits stays where it is, because
 * it belongs to a number.
 */
export function splitItems(text: string): string[] {
  const parts: string[] = [];
  let part = '';
  const chars = Array.from(text);
  chars.forEach((char, index) => {
    const inNumber = char === ',' && /\p{Nd}/u.test(chars[index - 1] ?? '') && /\p{Nd}/u.test(chars[index + 1] ?? '');
    if (/[,،;\n]/u.test(char) && !inNumber) {
      parts.push(part);
      part = '';
    } else part += char;
  });
  return [...parts, part].map(cleanItemName).filter((item) => item.length > 0);
}
