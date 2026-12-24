import type { LocalDate } from '@/domain/date/local-date';
import { CURRENCIES, symbolPrefix } from '@/domain/money/currency';
import { toBengaliDigits, type MoneyFormat } from '@/domain/money/money';
import type { Language } from '@/domain/settings/settings';

const MONTHS: Readonly<Record<Language, readonly string[]>> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  bn: ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'],
};

/** A whole number in the digits of the UI language. */
export function formatCount(value: number, language: Language): string {
  const text = String(Math.trunc(value));
  return language === 'bn' ? toBengaliDigits(text) : text;
}

/** "5 Dec 2026" / "৫ ডিসেম্বর ২০২৬". The date is a calendar date and is never shifted by time zone. */
export function formatDate(date: LocalDate, language: Language): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const month = match ? MONTHS[language][Number(match[2]) - 1] : undefined;
  if (!match || month === undefined) return date;
  const text = `${Number(match[3])} ${month} ${match[1]}`;
  return language === 'bn' ? toBengaliDigits(text) : text;
}

/** "1 Dec – 7 Dec 2026", "28 Dec 2026 – 3 Jan 2027", or one date when both ends are the same. */
export function formatDateRange(range: { readonly from: LocalDate; readonly to: LocalDate }, language: Language): string {
  if (range.from === range.to) return formatDate(range.from, language);
  const from = formatDate(range.from, language);
  const to = formatDate(range.to, language);
  if (range.from.slice(0, 4) !== range.to.slice(0, 4)) return `${from} – ${to}`;
  const fromWithoutYear = from.slice(0, from.lastIndexOf(' '));
  return `${fromWithoutYear} – ${to}`;
}

/** "December 2026" style month and year, for report headings. */
export function formatMonth(date: LocalDate, language: Language): string {
  const match = /^(\d{4})-(\d{2})/.exec(date);
  const month = match ? FULL_MONTHS[language][Number(match[2]) - 1] : undefined;
  if (!match || month === undefined) return date;
  const text = `${month} ${match[1]}`;
  return language === 'bn' ? toBengaliDigits(text) : text;
}

/** Short month name ("Jan" / "জানু"), for chart labels. */
export function formatMonthShort(date: LocalDate, language: Language): string {
  const month = SHORT_MONTHS[language][Number(date.slice(5, 7)) - 1];
  return month ?? date;
}

/** The year of a date in the UI language's digits. */
export function formatYear(date: LocalDate, language: Language): string {
  return language === 'bn' ? toBengaliDigits(date.slice(0, 4)) : date.slice(0, 4);
}

/** Day of the month, for chart labels. */
export function formatDayOfMonth(date: LocalDate, language: Language): string {
  return formatCount(Number(date.slice(8, 10)), language);
}

const FULL_MONTHS: Readonly<Record<Language, readonly string[]>> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  bn: MONTHS.bn,
};

const SHORT_MONTHS: Readonly<Record<Language, readonly string[]>> = {
  en: MONTHS.en,
  bn: ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলা', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'],
};

const WEEKDAYS_SHORT: Readonly<Record<Language, readonly string[]>> = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  bn: ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'],
};

/** Short weekday name, 0 = Sunday. */
export function formatWeekdayShort(weekday: number, language: Language): string {
  return WEEKDAYS_SHORT[language][weekday] ?? '';
}

const LAKH_UNITS = [
  { size: 10_000_000, en: 'Cr', bn: ' কোটি' },
  { size: 100_000, en: 'L', bn: ' লাখ' },
  { size: 1_000, en: 'k', bn: ' হাজার' },
] as const;

const THOUSAND_UNITS = [
  { size: 1_000_000_000, en: 'B', bn: ' বিলিয়ন' },
  { size: 1_000_000, en: 'M', bn: ' মিলিয়ন' },
  { size: 1_000, en: 'k', bn: ' হাজার' },
] as const;

/**
 * A rounded amount for chart axes: "৳850", "৳12.5k", "৳1.2L" (lakh), "৳3.4Cr" (crore), or "$1.2M"
 * where the currency groups by thousands; Bangla uses হাজার, লাখ and কোটি. Display only, from integer poisha with integer arithmetic; never used as money.
 */
export function formatCompactAmount(minor: number, { language, symbol, currency }: MoneyFormat): string {
  const negative = minor < 0;
  const amount = Math.floor(Math.abs(minor) / 100);
  const units = CURRENCIES[currency].grouping === 'lakh' ? LAKH_UNITS : THOUSAND_UNITS;
  let body = String(amount);
  for (const unit of units) {
    if (amount >= unit.size) {
      // Tenths of the unit, rounded half up, as whole numbers.
      const tenths = Math.floor((amount * 10 + unit.size / 2) / unit.size);
      const whole = Math.floor(tenths / 10);
      const fraction = tenths % 10;
      body = `${whole}${fraction === 0 ? '' : `.${fraction}`}${language === 'bn' ? unit.bn : unit.en}`;
      break;
    }
  }
  const localized = language === 'bn' ? toBengaliDigits(body) : body;
  return `${negative ? '−' : ''}${symbolPrefix(symbol)}${localized}`;
}

/** A non-money number with one decimal place ("1.4"), in the digits of the UI language. */
export function formatDecimal(value: number, language: Language): string {
  const tenths = Math.round(Math.max(0, value) * 10);
  const text = `${Math.trunc(tenths / 10)}.${tenths % 10}`;
  return language === 'bn' ? toBengaliDigits(text) : text;
}

/** A file or memory size: "563 MB" under 1 GB, else "1.1 GB" (1024-based, as phones show it). */
export function formatBytes(bytes: number, language: Language): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${formatCount(Math.round(mb), language)} MB`;
  return `${formatDecimal(mb / 1024, language)} GB`;
}
