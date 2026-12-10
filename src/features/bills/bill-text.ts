import type { LocalDate } from '@/domain/date/local-date';
import type { Frequency } from '@/domain/recurring/schedule';
import type { Language } from '@/domain/settings/settings';
import { formatCount, formatDate } from '@/localization/format';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

type T = (key: TranslationKey, params?: TranslationParams) => string;

/** "5 Dec" / "৫ ডিসেম্বর": the year is left out for dates in the current year. */
export function shortDate(date: LocalDate, language: Language, today: LocalDate): string {
  const full = formatDate(date, language);
  if (date.slice(0, 4) !== today.slice(0, 4)) return full;
  const cut = full.lastIndexOf(' ');
  return cut > 0 ? full.slice(0, cut) : full;
}

/** "due tomorrow, 5 Dec", "due today", "3 days since it was due". */
export function dueText(daysFromToday: number, dueDate: LocalDate, t: T, language: Language, today: LocalDate): string {
  const date = shortDate(dueDate, language, today);
  if (daysFromToday === 0) return t('bills.card.dueToday');
  if (daysFromToday === 1) return t('bills.card.dueTomorrow', { date });
  if (daysFromToday > 1) return t('bills.card.dueIn', { n: formatCount(daysFromToday, language), date });
  if (daysFromToday === -1) return t('bills.card.lateOne');
  return t('bills.card.late', { n: formatCount(-daysFromToday, language) });
}

export function frequencyLabel(frequency: Frequency, intervalDays: number | null, t: T, language: Language): string {
  return frequency === 'custom'
    ? t('bills.frequency.custom', { n: formatCount(intervalDays ?? 0, language) })
    : t(`bills.frequency.${frequency}`);
}

export function perLabel(frequency: Frequency, intervalDays: number | null, t: T, language: Language): string {
  return frequency === 'custom' ? t('bills.per.custom', { n: formatCount(intervalDays ?? 0, language) }) : t(`bills.per.${frequency}`);
}
