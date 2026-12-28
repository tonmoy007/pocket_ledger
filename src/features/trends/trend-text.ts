import type { ReportSpan } from '@/domain/report/report';
import type { Change, TrendRanges } from '@/domain/report/spend-trend';
import type { Language } from '@/domain/settings/settings';
import { formatCount, formatDateRange } from '@/localization/format';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

type T = (key: TranslationKey, params?: TranslationParams) => string;
type Money = (minor: number) => string;

export interface ChangeText {
  /** Null when there is no direction to point in. */
  readonly up: boolean | null;
  readonly shown: string;
  readonly spoken: string;
}

/** The words under an amount. The arrow says the direction on screen; the spoken words say it too. */
export function changeText(change: Change, t: T, language: Language, money: Money): ChangeText {
  switch (change.kind) {
    case 'same':
      return { up: null, shown: t('trend.same'), spoken: t('trend.spoken.same') };
    case 'new':
      return { up: null, shown: t('trend.new'), spoken: t('trend.spoken.new') };
    case 'percent': {
      const shown = t('home.categories.share', { percent: formatCount(change.percent, language) });
      return { up: change.up, shown, spoken: t(change.up ? 'trend.spoken.up' : 'trend.spoken.down', { change: shown }) };
    }
    case 'amount': {
      const shown = money(change.minor);
      return { up: true, shown, spoken: t('trend.spoken.up', { change: shown }) };
    }
    default: {
      const unknown: never = change;
      return { up: null, shown: String(unknown), spoken: '' };
    }
  }
}

/** What the change is measured against and what the bars are. Null for a custom range, which has neither. */
export function trendNote(period: ReportSpan, ranges: TrendRanges | null, past: boolean, t: T, language: Language, bars = true): string | null {
  if (period === 'custom' || ranges === null) return null;
  if (!past) return t('trend.note.first');
  return t(bars ? `trend.note.${period}` : 'trend.note.barsHidden', { range: formatDateRange(ranges.before, language), n: formatCount(ranges.bars.length, language) });
}
