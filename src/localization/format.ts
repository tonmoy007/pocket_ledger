import type { LocalDate } from '@/domain/date/local-date';
import { toBengaliDigits } from '@/domain/money/money';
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
