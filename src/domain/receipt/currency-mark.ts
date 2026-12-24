import type { CurrencyCode } from '@/domain/money/currency';
import { toAsciiDigits } from '@/domain/money/money';

/** What is printed beside amounts, and the currencies it can mean. Only marks that are hard to mistake. */
const MARKS: readonly { readonly pattern: string; readonly codes: readonly CurrencyCode[] }[] = [
  { pattern: String.raw`৳|\btk\b\.?|\btaka\b|\bbdt\b`, codes: ['BDT'] },
  { pattern: String.raw`₹|\binr\b`, codes: ['INR'] },
  { pattern: String.raw`\brs\b\.?`, codes: ['INR', 'PKR', 'NPR'] },
  { pattern: String.raw`\bpkr\b`, codes: ['PKR'] },
  { pattern: String.raw`\bnpr\b`, codes: ['NPR'] },
  { pattern: String.raw`€|\beur\b`, codes: ['EUR'] },
  { pattern: String.raw`£|\bgbp\b`, codes: ['GBP'] },
  { pattern: String.raw`¥|\bjpy\b`, codes: ['JPY'] },
  { pattern: String.raw`\$`, codes: ['USD', 'SGD', 'CAD', 'AUD'] },
  { pattern: String.raw`\busd\b`, codes: ['USD'] },
  { pattern: String.raw`\bsgd\b`, codes: ['SGD'] },
  { pattern: String.raw`\bcad\b`, codes: ['CAD'] },
  { pattern: String.raw`\baud\b`, codes: ['AUD'] },
  { pattern: String.raw`\bsar\b`, codes: ['SAR'] },
  { pattern: String.raw`\baed\b`, codes: ['AED'] },
  { pattern: String.raw`\bqar\b`, codes: ['QAR'] },
  { pattern: String.raw`\bmyr\b|\brm\b`, codes: ['MYR'] },
];

/**
 * The currency mark on a receipt that is not in the ledger's currency, as printed, or null. A mark only
 * counts beside a number, and one mark of the ledger's own currency settles it: many receipts here also
 * print a card network's or a foreign price. It never changes an amount; the screen only says so (D-209).
 */
export function foreignCurrencyMark(rawText: string, ledger: CurrencyCode): string | null {
  const text = toAsciiDigits(rawText);
  let foreign: string | null = null;
  for (const mark of MARKS) {
    const beside = new RegExp(String.raw`(${mark.pattern})\s*[:=]?\s*\d|\d\s*(${mark.pattern})`, 'i');
    const glued = mark.pattern.includes('\\btk\\b') ? /\b(tk)\.?\d/i.exec(text) : null;
    const match = beside.exec(text) ?? glued;
    if (match === null) continue;
    if (mark.codes.includes(ledger)) return null;
    foreign ??= (match[1] ?? match[2] ?? '').trim();
  }
  return foreign;
}
