/** Calendar date without a time zone, always `YYYY-MM-DD`. */
export type LocalDate = string;

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

/** Builds a date string, or null when the day does not exist in the calendar. */
export function makeLocalDate(year: number, month: number, day: number): LocalDate | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

export function isValidLocalDate(value: string): value is LocalDate {
  const match = LOCAL_DATE.exec(value);
  if (!match) return false;
  return makeLocalDate(Number(match[1]), Number(match[2]), Number(match[3])) === value;
}

/** The calendar date a number of days later (negative: earlier). Calendar arithmetic, no time zone. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const match = LOCAL_DATE.exec(date);
  if (!match || !isValidLocalDate(date) || !Number.isInteger(days)) {
    throw new RangeError('addDays needs a calendar date and a whole number of days');
  }
  const shifted = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  const result = makeLocalDate(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
  if (result === null) throw new RangeError('addDays went outside the supported calendar years');
  return result;
}

/** The device's local calendar date for an instant. */
export function toLocalDate(instant: Date): LocalDate {
  return `${pad(instant.getFullYear(), 4)}-${pad(instant.getMonth() + 1, 2)}-${pad(instant.getDate(), 2)}`;
}

function utcDay(date: LocalDate): number {
  const match = LOCAL_DATE.exec(date);
  if (!match || !isValidLocalDate(date)) throw new RangeError('Not a calendar date');
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return utcDay(to) - utcDay(from);
}

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export function dayOfWeek(date: LocalDate): number {
  return ((utcDay(date) % 7) + 7 + 4) % 7;
}
