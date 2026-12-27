import { addDays, type LocalDate } from '@/domain/date/local-date';
import { OVERDUE_CARD_DAYS, scheduleOf, type Bill } from '@/domain/recurring/bill';
import { nextDueOnOrAfter, timesPerYear } from '@/domain/recurring/schedule';

/** Income the user said repeats (D-255), as the next income date reads it. */
export interface PlannedIncome {
  readonly name: string;
  readonly nextDate: LocalDate;
  readonly amountMinor: number;
  /** Used only to tell which of several incomes is the main one. */
  readonly yearlyMinor: number;
}

/**
 * When a repeating income is next expected. A date that passed without "Received" still counts for
 * as long as its card is shown (three days); after that the app looks to the next date, so one
 * forgotten tap does not hold up "Today" for a month.
 */
export function plannedIncome(
  bill: Pick<Bill, 'name' | 'frequency' | 'intervalDays' | 'anchorDate'>,
  usualMinor: number,
  openDates: readonly LocalDate[],
  latestWritten: LocalDate | null,
  today: LocalDate,
): PlannedIncome {
  const waiting = openDates.filter((date) => date >= addDays(today, -OVERDUE_CARD_DAYS)).sort()[0];
  // Every date written so far is settled or passed, so the next one starts after the last of them.
  const from = latestWritten !== null && latestWritten >= today ? addDays(latestWritten, 1) : today;
  return {
    name: bill.name,
    nextDate: waiting ?? nextDueOnOrAfter(scheduleOf(bill), from),
    amountMinor: usualMinor,
    yearlyMinor: usualMinor * timesPerYear(bill.frequency, bill.intervalDays),
  };
}
