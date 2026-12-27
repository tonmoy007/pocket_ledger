import { addDays, makeLocalDate, type LocalDate } from './local-date';

/**
 * Between a calendar date and the `Date` a system date picker works with. Noon is used so that a
 * clock change at midnight can never move the day.
 */
export function toPickerDate(date: LocalDate): Date {
  return new Date(`${date}T12:00:00`);
}

/** The calendar day a system date picker returned, in the device's own time. */
export function fromPickerDate(picked: Date): LocalDate | null {
  return makeLocalDate(picked.getFullYear(), picked.getMonth() + 1, picked.getDate());
}

/** The nearest allowed date. With `min` after `max` nothing fits, and `max` wins. */
export function clampDate(date: LocalDate, min: LocalDate | null, max: LocalDate | null): LocalDate {
  const low = min !== null && date < min ? min : date;
  return max !== null && low > max ? max : low;
}

export interface DateShortcut {
  readonly key: 'today' | 'yesterday';
  readonly date: LocalDate;
}

/** Today and Yesterday, leaving out the ones the limits rule out. */
export function dateShortcuts(today: LocalDate, min: LocalDate | null, max: LocalDate | null): DateShortcut[] {
  const all: DateShortcut[] = [
    { key: 'today', date: today },
    { key: 'yesterday', date: addDays(today, -1) },
  ];
  return all.filter(({ date }) => clampDate(date, min, max) === date);
}
