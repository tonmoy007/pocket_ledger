import { toBengaliDigits } from '@/domain/money/money';
import type { Language } from '@/domain/settings/settings';

/** Display only: quantity is never multiplied into money (SRS §5.4). */
export function formatQuantity(quantity: number, language: Language): string {
  const text = String(Number(quantity.toFixed(4)));
  return language === 'bn' ? toBengaliDigits(text) : text;
}

/** "2 × 55.00" or "× 2" for more or less than one, else null. */
export function quantityText(line: { readonly quantity: number | null; readonly unitPriceMinor?: number | null }, money: (minor: number) => string, language: Language): string | null {
  // One of a thing costs what the line says already.
  if (line.quantity === null || line.quantity === 1) return null;
  const quantity = formatQuantity(line.quantity, language);
  if (line.unitPriceMinor != null) return `${quantity} × ${money(line.unitPriceMinor)}`;
  return `× ${quantity}`;
}
