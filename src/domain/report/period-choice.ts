import { makeLocalDate, type LocalDate } from '@/domain/date/local-date';

/** One cell of the report's month or year grid. */
export interface PeriodChoice {
  /** First day of the month or year. */
  readonly from: LocalDate;
  /** False when the whole period is after today. */
  readonly enabled: boolean;
}

export const YEARS_PER_PAGE = 12;

function choice(year: number, month: number, today: LocalDate): PeriodChoice[] {
  const from = makeLocalDate(year, month, 1);
  return from === null ? [] : [{ from, enabled: from <= today }];
}

export function monthChoices(year: number, today: LocalDate): PeriodChoice[] {
  return Array.from({ length: 12 }, (_, index) => choice(year, index + 1, today)).flat();
}

export function yearChoices(firstYear: number, today: LocalDate): PeriodChoice[] {
  return Array.from({ length: YEARS_PER_PAGE }, (_, index) => choice(firstYear + index, 1, today)).flat();
}

/** First year of the page that holds `year`, when the newest page ends with this year. */
export function yearPageStart(year: number, thisYear: number): number {
  const pagesBack = Math.max(0, Math.floor((thisYear - year) / YEARS_PER_PAGE));
  return thisYear - YEARS_PER_PAGE + 1 - pagesBack * YEARS_PER_PAGE;
}
