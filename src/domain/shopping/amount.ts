import { toAsciiDigits, toBengaliDigits } from '@/domain/money/money';
import type { Language } from '@/domain/settings/settings';

/**
 * Amounts of things: whole grams, millilitres, pieces, packs or bunches, with the unit the user
 * thinks in. Integers only, like money.
 */
export const ITEM_UNITS = ['kg', 'g', 'l', 'ml', 'piece', 'dozen', 'hali', 'pack', 'bunch'] as const;
export type ItemUnit = (typeof ITEM_UNITS)[number];

export type AmountKind = 'weight' | 'volume' | 'count' | 'pack' | 'bunch';

const UNITS: Readonly<Record<ItemUnit, { readonly kind: AmountKind; readonly factor: number }>> = {
  kg: { kind: 'weight', factor: 1000 },
  g: { kind: 'weight', factor: 1 },
  l: { kind: 'volume', factor: 1000 },
  ml: { kind: 'volume', factor: 1 },
  piece: { kind: 'count', factor: 1 },
  dozen: { kind: 'count', factor: 12 },
  hali: { kind: 'count', factor: 4 },
  pack: { kind: 'pack', factor: 1 },
  bunch: { kind: 'bunch', factor: 1 },
};

export const MAX_AMOUNT_BASE = 100_000_000;

export interface ItemAmount {
  /** Whole grams, millilitres, pieces, packs or bunches. */
  readonly base: number;
  readonly unit: ItemUnit;
}

export function isItemUnit(value: string): value is ItemUnit {
  return (ITEM_UNITS as readonly string[]).includes(value);
}

export function amountKind(unit: ItemUnit): AmountKind {
  return UNITS[unit].kind;
}

/** "1.5" kg → 1500 g. Null when it is not a positive amount that comes out whole. */
export function parseItemAmount(text: string, unit: ItemUnit): ItemAmount | null {
  const match = /^(\d{1,8})(?:\.(\d{1,3}))?$/.exec(toAsciiDigits(text).trim());
  if (match === null) return null;
  const fraction = match[2] ?? '';
  const scaled = Number(`${match[1]}${fraction}`) * UNITS[unit].factor;
  const divisor = 10 ** fraction.length;
  if (scaled % divisor !== 0) return null;
  const base = scaled / divisor;
  return base >= 1 && base <= MAX_AMOUNT_BASE ? { base, unit } : null;
}

/** The number in front of the unit, ASCII digits: 1500 g in kg → "1.5". */
export function amountNumber(amount: ItemAmount): string {
  const { factor } = UNITS[amount.unit];
  const whole = Math.floor(amount.base / factor);
  const rest = amount.base % factor;
  if (rest === 0) return String(whole);
  // Hundredths are enough to read; a dozen can leave thirds ("1.33 dozen").
  const digits = factor === 1000 ? 3 : 2;
  const fraction = String(Math.round((rest * 10 ** digits) / factor)).padStart(digits, '0');
  return `${whole}.${fraction}`.replace(/\.?0+$/, '');
}

export function amountDigits(amount: ItemAmount, language: Language): string {
  const text = amountNumber(amount);
  return language === 'bn' ? toBengaliDigits(text) : text;
}

/** True when the two can be added up: 500 g and 2 kg can, 2 packs and 500 g cannot. */
export function sameKind(a: ItemAmount, b: ItemAmount): boolean {
  return UNITS[a.unit].kind === UNITS[b.unit].kind;
}

/**
 * The sum in the first one's unit, or in the base unit when that would not come out even
 * (1 dozen + 5 pieces = 17 pieces). Null when they cannot be added.
 */
export function addAmounts(a: ItemAmount, b: ItemAmount): ItemAmount | null {
  if (!sameKind(a, b)) return null;
  const base = a.base + b.base;
  if (base > MAX_AMOUNT_BASE) return null;
  const { kind, factor } = UNITS[a.unit];
  return { base, unit: kind === 'count' && base % factor !== 0 ? 'piece' : a.unit };
}
