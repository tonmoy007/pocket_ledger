import { makeLocalDate, type LocalDate } from '@/domain/date/local-date';
import { toAsciiDigits } from '@/domain/money/money';

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};
const MONTH_NAMES = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
const EARLIEST_YEAR = 2000;

function fullYear(text: string): number {
  const year = Number(text);
  return text.length === 2 ? 2000 + year : year;
}

function accept(year: number, month: number, day: number, today: LocalDate): LocalDate | null {
  if (year < EARLIEST_YEAR) return null;
  const date = makeLocalDate(year, month, day);
  // A receipt cannot be dated after today; such a reading is a misread.
  return date !== null && date <= today ? date : null;
}

/**
 * Finds the first plausible calendar date in a piece of receipt text.
 * Numeric dates are read day-first (the convention in Bangladesh); month-first is tried
 * only when day-first is not a real date on or before today.
 */
export function findReceiptDate(text: string, today: LocalDate): LocalDate | null {
  const source = toAsciiDigits(text).toLowerCase();

  for (const match of source.matchAll(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) {
    const date = accept(Number(match[1]), Number(match[2]), Number(match[3]), today);
    if (date) return date;
  }

  for (const match of source.matchAll(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/g)) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const year = fullYear(match[3] ?? '');
    const date = accept(year, second, first, today) ?? accept(year, first, second, today);
    if (date) return date;
  }

  const dayMonthYear = new RegExp(`(?<!\\d)(\\d{1,2})[-\\s/.,]*(${MONTH_NAMES})[a-z]*[-\\s/.,]*(\\d{4}|\\d{2})(?!\\d)`, 'g');
  for (const match of source.matchAll(dayMonthYear)) {
    const date = accept(fullYear(match[3] ?? ''), MONTHS[match[2] ?? ''] ?? 0, Number(match[1]), today);
    if (date) return date;
  }

  const monthDayYear = new RegExp(`(${MONTH_NAMES})[a-z]*[-\\s/.,]*(\\d{1,2})(?:st|nd|rd|th)?[-\\s/.,]*(\\d{4})(?!\\d)`, 'g');
  for (const match of source.matchAll(monthDayYear)) {
    const date = accept(Number(match[3]), MONTHS[match[1] ?? ''] ?? 0, Number(match[2]), today);
    if (date) return date;
  }

  return null;
}
