import { getCalendars, getLocales } from 'expo-localization';

import type { Weekday } from '@/domain/dashboard/dashboard';
import type { Language } from '@/domain/settings/settings';

export function getDeviceLanguage(): Language {
  const [primary] = getLocales();
  return primary.languageCode === 'bn' ? 'bn' : 'en';
}

/** The device calendar's first day of the week, 0 = Sunday … 6 = Saturday; null when unknown. */
export function getDeviceFirstWeekday(): Weekday | null {
  const [calendar] = getCalendars();
  return toWeekday(calendar?.firstWeekday ?? null);
}

const WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/** expo-localization numbers weekdays 1 = Sunday … 7 = Saturday. */
export function toWeekday(firstWeekday: number | null): Weekday | null {
  if (firstWeekday === null || !Number.isInteger(firstWeekday)) return null;
  return WEEKDAYS[firstWeekday - 1] ?? null;
}
