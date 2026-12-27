import { addDays, type LocalDate } from '@/domain/date/local-date';
import type { WidgetPalette } from '@/theme/widget-colors';

import type { WidgetDay, WidgetSnapshot } from '../widget-snapshot';

/**
 * Turns the text prepared for the widgets into what the iPhone needs (D-267): one entry per day,
 * each with the moment it takes over. The iPhone keeps these as plain values, which cannot be null.
 */

export type Palettes = { readonly light: WidgetPalette; readonly dark: WidgetPalette };

export interface QuickAddProps {
  readonly colors: Palettes;
  readonly labels: WidgetSnapshot['labels'];
  readonly items: readonly { readonly name: string; readonly url: string }[];
}

export interface TodayProps {
  readonly colors: Palettes;
  readonly labels: WidgetSnapshot['labels'];
  /** `open`: no prepared day is left, so the widget asks for the app instead of showing an old figure. */
  readonly state: 'day' | 'open';
  /** The currency symbol is drawn smaller than the digits after it. */
  readonly symbol: string;
  readonly digits: string;
  readonly line: string;
  /** The small widget has room for the entry count, which stands in for a hidden amount, but not for the month. */
  readonly smallLine: string;
  readonly share: string;
  readonly shareShort: string;
  /** 0 to 1. */
  readonly fill: number;
  readonly tone: WidgetDay['tone'];
  readonly spoken: string;
}

export interface TimelineEntry<Props> {
  readonly date: Date;
  readonly props: Props;
}

const BLANK_DAY = { symbol: '', digits: '', line: '', smallLine: '', share: '', shareShort: '', fill: 0, tone: 'empty', spoken: '' } as const;

/** The first moment of a calendar day on this phone. */
function startOfDay(date: LocalDate): Date {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** The Today widget without a figure. */
export function openTodayProps(labels: WidgetSnapshot['labels'], colors: Palettes): TodayProps {
  return { ...BLANK_DAY, colors, labels, state: 'open' };
}

export function todayTimeline(snapshot: WidgetSnapshot, colors: Palettes): TimelineEntry<TodayProps>[] {
  const { labels, symbol, hidden } = snapshot;
  const entries = snapshot.days.map((day): TimelineEntry<TodayProps> => {
    const digitsAt = day.amount.startsWith(symbol) ? symbol.length : 0;
    return {
      date: startOfDay(day.date),
      props: {
        colors,
        labels,
        state: 'day',
        symbol: day.amount.slice(0, digitsAt),
        digits: day.amount.slice(digitsAt),
        line: day.line,
        smallLine: hidden ? day.line : '',
        share: day.share,
        shareShort: day.shareShort,
        fill: day.fill / 100,
        tone: day.tone,
        spoken: day.spoken,
      },
    };
  });
  const last = snapshot.days.at(-1);
  if (last !== undefined) entries.push({ date: startOfDay(addDays(last.date, 1)), props: openTodayProps(labels, colors) });
  return entries;
}

export function quickAddProps(snapshot: Pick<WidgetSnapshot, 'labels' | 'items'>, colors: Palettes): QuickAddProps {
  return {
    colors,
    labels: snapshot.labels,
    items: snapshot.items.map(({ id, name, type }) => ({ name, url: `pocketledger://quick-add?type=${type}&item=${encodeURIComponent(id)}` })),
  };
}
