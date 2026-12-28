import { addDays, dayOfWeek } from '@/domain/date/local-date';
import type { Bucket, ReportPeriod, ReportSnapshot } from '@/domain/report/report';
import type { DateRange } from '@/domain/transaction/transaction-query';
import { formatDate, formatDateRange, formatDayOfMonth, formatMonth, formatMonthShort, formatWeekdayShort, formatYear } from '@/localization/format';

export type Language = 'en' | 'bn';
export type Money = (minor: number) => string;

/** The name of the period being shown: "December 2026", "2026" or its first and last day. */
export function periodTitle(snapshot: ReportSnapshot, language: Language): string {
  switch (snapshot.period) {
    case 'week':
    case 'custom':
      return formatDateRange(snapshot.range, language);
    case 'month':
      return formatMonth(snapshot.range.from, language);
    case 'year':
      return formatYear(snapshot.range.from, language);
    default: {
      const unknown: never = snapshot.period;
      return String(unknown);
    }
  }
}

/** The short label under a bar; empty where the bars are too close for one each. */
export function bucketLabel(bucket: Bucket, snapshot: ReportSnapshot, language: Language): string {
  const count = snapshot.buckets.length;
  if (snapshot.unit === 'year') return count <= 8 || Number(bucket.range.from.slice(0, 4)) % 5 === 0 ? formatYear(bucket.range.from, language) : '';
  // Past a year of month bars, only the quarters have room for a name.
  if (snapshot.unit === 'month') return count <= 12 || Number(bucket.range.from.slice(5, 7)) % 3 === 1 ? formatMonthShort(bucket.range.from, language) : '';
  if (snapshot.period === 'week') return formatWeekdayShort(dayOfWeek(bucket.range.from), language);
  const day = Number(bucket.range.from.slice(8, 10));
  // A month has up to 31 bars: label the 1st and every 5th day so the labels never collide.
  return count <= 10 || day === 1 || day % 5 === 0 ? formatDayOfMonth(bucket.range.from, language) : '';
}

/** The full name of a bar, for the line under the chart and screen readers. */
export function bucketName(bucket: Bucket, snapshot: ReportSnapshot, language: Language): string {
  const { from, to } = bucket.range;
  if (snapshot.unit === 'day') return formatDate(from, language);
  // A bar at the end of a custom range can cover part of its month or year: then its days are named.
  const start = snapshot.unit === 'month' ? '-01' : '-01-01';
  if (!from.endsWith(start) || !addDays(to, 1).endsWith(start)) return formatDateRange(bucket.range, language);
  return snapshot.unit === 'month' ? formatMonth(from, language) : formatYear(from, language);
}

/** The short label of one period in the trend. */
export function trendLabel(range: DateRange, period: ReportPeriod, language: Language): string {
  switch (period) {
    case 'week':
      return formatDayOfMonth(range.from, language) + ' ' + formatMonthShort(range.from, language);
    case 'month':
      return formatMonthShort(range.from, language);
    case 'year':
      return formatYear(range.from, language);
    default: {
      const unknown: never = period;
      return String(unknown);
    }
  }
}
