import { addDays, isValidLocalDate, makeLocalDate, toLocalDate } from '@/domain/date/local-date';
import { findReceiptDate } from '@/domain/receipt/parse-date';

const TODAY = '2026-12-08';

describe('local dates', () => {
  it('moves by whole calendar days across month, year and leap-day boundaries', () => {
    expect(addDays('2026-12-08', -1)).toBe('2026-12-07');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-08', 0)).toBe('2026-12-08');
  });

  it('refuses a date that is not a calendar date, or part of a day', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
    expect(() => addDays('08/12/2026', 1)).toThrow(RangeError);
    expect(() => addDays('2026-12-08', 0.5)).toThrow(RangeError);
  });

  it('builds only real calendar dates', () => {
    expect(makeLocalDate(2026, 12, 8)).toBe('2026-12-08');
    expect(makeLocalDate(2024, 2, 29)).toBe('2024-02-29');
    expect(makeLocalDate(2026, 2, 29)).toBeNull();
    expect(makeLocalDate(2026, 13, 1)).toBeNull();
    expect(makeLocalDate(2026, 4, 31)).toBeNull();
  });

  it('validates the stored format', () => {
    expect(isValidLocalDate('2026-12-08')).toBe(true);
    expect(isValidLocalDate('2026-02-30')).toBe(false);
    expect(isValidLocalDate('08-12-2026')).toBe(false);
    expect(isValidLocalDate('2026-1-5')).toBe(false);
  });

  it('uses the local calendar day of an instant', () => {
    expect(toLocalDate(new Date(2026, 11, 8, 23, 59))).toBe('2026-12-08');
    expect(toLocalDate(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
  });
});

describe('findReceiptDate', () => {
  it.each([
    ['Date: 05/12/2026 14:35', '2026-12-05'],
    ['Date 05-12-2026', '2026-12-05'],
    ['05.12.26', '2026-12-05'],
    ['2026-12-05 14:35:10', '2026-12-05'],
    ['Dt: 5 Dec 2026', '2026-12-05'],
    ['05-Dec-26 02:35 PM', '2026-12-05'],
    ['December 5, 2026', '2026-12-05'],
    ['তারিখ ০৫/১২/২০২৬', '2026-12-05'],
    ['Invoice 10045871 Date:1/2/2026', '2026-02-01'],
  ])('reads %p as %p', (text, expected) => {
    expect(findReceiptDate(text, TODAY)).toBe(expected);
  });

  it('reads numeric dates day-first, and month-first only when day-first is impossible', () => {
    expect(findReceiptDate('03/04/2026', TODAY)).toBe('2026-04-03');
    expect(findReceiptDate('12/25/2025', TODAY)).toBe('2025-12-25');
  });

  it('falls back to month-first when day-first would be in the future', () => {
    expect(findReceiptDate('11/12/2026', TODAY)).toBe('2026-11-12');
  });

  it.each(['no date here', '31/02/2026', '25/12/2026', '12-34-5678', 'BIN: 000123456-0101', '05/12/1999', 'Time 14:35:10'])(
    'finds nothing in %p',
    (text) => {
      expect(findReceiptDate(text, TODAY)).toBeNull();
    },
  );
});
