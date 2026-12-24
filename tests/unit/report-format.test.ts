import {
  formatCompactAmount,
  formatDateRange,
  formatDayOfMonth,
  formatMonth,
  formatMonthShort,
  formatWeekdayShort,
  formatYear,
} from '@/localization/format';

describe('report formatting', () => {
  it('writes a date range once per year', () => {
    expect(formatDateRange({ from: '2026-12-01', to: '2026-12-07' }, 'en')).toBe('1 Dec – 7 Dec 2026');
    expect(formatDateRange({ from: '2026-12-28', to: '2027-01-03' }, 'en')).toBe('28 Dec 2026 – 3 Jan 2027');
    expect(formatDateRange({ from: '2026-12-09', to: '2026-12-09' }, 'en')).toBe('9 Dec 2026');
    expect(formatDateRange({ from: '2026-12-01', to: '2026-12-07' }, 'bn')).toBe('১ ডিসেম্বর – ৭ ডিসেম্বর ২০২৬');
  });

  it('names months, years, days and weekdays in both languages', () => {
    expect(formatMonth('2026-12-01', 'en')).toBe('December 2026');
    expect(formatMonth('2026-12-01', 'bn')).toBe('ডিসেম্বর ২০২৬');
    expect(formatMonthShort('2026-02-01', 'en')).toBe('Feb');
    expect(formatMonthShort('2026-02-01', 'bn')).toBe('ফেব্রু');
    expect(formatYear('2026-05-01', 'bn')).toBe('২০২৬');
    expect(formatDayOfMonth('2026-12-05', 'en')).toBe('5');
    expect(formatWeekdayShort(5, 'en')).toBe('Fri');
    expect(formatWeekdayShort(6, 'bn')).toBe('শনি');
  });

  it('rounds chart amounts to thousands, lakhs and crores', () => {
    expect(formatCompactAmount(85_000, { language: 'en', symbol: '৳', currency: 'BDT' })).toBe('৳850');
    expect(formatCompactAmount(1_250_000, { language: 'en', symbol: '৳', currency: 'BDT' })).toBe('৳12.5k');
    expect(formatCompactAmount(1_200_000, { language: 'en', symbol: '৳', currency: 'BDT' })).toBe('৳12k');
    expect(formatCompactAmount(15_000_000, { language: 'en', symbol: '৳', currency: 'BDT' })).toBe('৳1.5L');
    expect(formatCompactAmount(3_449_999_999, { language: 'en', symbol: '৳', currency: 'BDT' })).toBe('৳3.4Cr');
    expect(formatCompactAmount(99_999_900, { language: 'en', symbol: '৳', currency: 'BDT' })).toBe('৳10L');
    expect(formatCompactAmount(1_250_000, { language: 'bn', symbol: '৳', currency: 'BDT' })).toBe('৳১২.৫ হাজার');
    expect(formatCompactAmount(-15_000_000, { language: 'bn', symbol: '৳', currency: 'BDT' })).toBe('−৳১.৫ লাখ');
  });
});
