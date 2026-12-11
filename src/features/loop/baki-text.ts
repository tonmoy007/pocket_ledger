import { ageWeeks, type ReminderTone } from '@/domain/habit/baki';
import type { Language } from '@/domain/settings/settings';
import type { TranslationKey } from '@/localization/en';

import { count } from './loop-text';

type T = (key: TranslationKey, params?: Readonly<Record<string, string | number>>) => string;

/** "today", "5 days", "6 weeks": plain, never urgent. */
export function ageText(days: number, t: T, language: Language): string {
  if (days <= 0) return t('baki.age.today');
  if (days < 14) return t('baki.age.days', { days: count(days, language) });
  return t('baki.age.weeks', { weeks: count(ageWeeks(days), language) });
}

/** The templated reminder the user shares from their own messenger; the app never sends it. */
export function reminderText(tone: ReminderTone, name: string, amount: string, date: string, t: T): string {
  return t(`baki.reminder.${tone}`, { name, amount, date });
}
