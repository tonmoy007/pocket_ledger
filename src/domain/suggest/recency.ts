import { daysBetween, type LocalDate } from '@/domain/date/local-date';

/** A use this many days ago counts half as much as one today. */
export const HALF_LIFE_DAYS = 60;

/** How much one use still counts: habits that changed fade out. A date ahead counts like today. */
export function recencyWeight(day: LocalDate, today: LocalDate): number {
  return 0.5 ** (Math.max(0, daysBetween(day, today)) / HALF_LIFE_DAYS);
}
