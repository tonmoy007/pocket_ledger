import type { LocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import type { QuickAddOffer } from '@/domain/quick-add/quick-add';
import type { Language } from '@/domain/settings/settings';
import type { TransactionType } from '@/domain/transaction/transaction';
import { incomeBar, type BarTone } from '@/domain/widgets/income-bar';
import { formatCount } from '@/localization/format';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

/**
 * What the Android home screen widgets show (D-198 to D-203), as finished text. The app works it out
 * with the same code as Home; the native side only picks today's entry and draws it.
 */

/** Days prepared in advance, so the widget moves to the new day without the app being opened. */
export const WIDGET_DAYS = 7;
/** Saved Quick add items on the largest Quick add widget. */
export const WIDGET_ITEMS = 3;
export const WIDGET_HIDDEN_AMOUNT = '৳••••';

/** The figures of one calendar day, all from confirmed, live entries. */
export interface WidgetDayFigures {
  readonly date: LocalDate;
  readonly spentMinor: number;
  readonly count: number;
  /** The whole month that holds `date`, as on Home. */
  readonly monthExpenseMinor: number;
  readonly monthIncomeMinor: number;
}

export interface WidgetDay {
  readonly date: LocalDate;
  readonly amount: string;
  /** Entries today while amounts are hidden, else this month's spending. */
  readonly line: string;
  readonly share: string;
  readonly shareShort: string;
  readonly fill: number;
  readonly tone: BarTone;
  /** One sentence for TalkBack. */
  readonly spoken: string;
}

export interface WidgetItem {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly type: TransactionType;
}

export interface WidgetSnapshot {
  readonly v: 1;
  readonly hidden: boolean;
  readonly labels: {
    readonly spentToday: string;
    readonly expense: string;
    readonly scan: string;
    readonly income: string;
    readonly addExpense: string;
    readonly scanReceipt: string;
    readonly addIncome: string;
    readonly openTitle: string;
    readonly openBody: string;
  };
  readonly items: readonly WidgetItem[];
  readonly days: readonly WidgetDay[];
}

type Translate = (key: TranslationKey, params?: TranslationParams) => string;

function entriesText(count: number, language: Language, t: Translate): string {
  if (count === 0) return t('widget.entries.none');
  if (count === 1) return t('widget.entries.one');
  return t('widget.entries.many', { n: formatCount(count, language) });
}

function widgetDay(day: WidgetDayFigures, showAmounts: boolean, language: Language, t: Translate): WidgetDay {
  const bar = incomeBar(day.monthExpenseMinor, day.monthIncomeMinor);
  const amount = showAmounts ? formatAmount(day.spentMinor, language) : WIDGET_HIDDEN_AMOUNT;
  const line = showAmounts ? t('widget.month', { amount: formatAmount(day.monthExpenseMinor, language) }) : entriesText(day.count, language, t);
  const percent = bar.percent === null ? null : formatCount(bar.percent, language);
  const share = percent === null ? t('widget.share.none') : t('widget.share', { percent });
  return {
    date: day.date,
    amount,
    line,
    share,
    shareShort: percent === null ? t('widget.share.none') : t('widget.share.short', { percent }),
    fill: bar.fill,
    tone: bar.tone,
    spoken: `${t('widget.spentToday')}, ${showAmounts ? amount : t('home.amounts.hidden')}. ${line}. ${share}.`,
  };
}

/**
 * Builds the text for the widgets. While `showAmounts` is off, no amount goes in: only the entry
 * count, the percent of income spent and the names of saved items.
 */
export function buildWidgetSnapshot(input: {
  readonly days: readonly WidgetDayFigures[];
  readonly offers: readonly QuickAddOffer[];
  readonly showAmounts: boolean;
  readonly language: Language;
  readonly t: Translate;
}): WidgetSnapshot {
  const { t, language, showAmounts } = input;
  return {
    v: 1,
    hidden: !showAmounts,
    labels: {
      spentToday: t('widget.spentToday'),
      expense: t('widget.expense'),
      scan: t('widget.scan'),
      income: t('widget.income'),
      addExpense: t('widget.addExpense'),
      scanReceipt: t('widget.scanReceipt'),
      addIncome: t('widget.addIncome'),
      openTitle: t('widget.open.title'),
      openBody: t('widget.open.body'),
    },
    items: input.offers.slice(0, WIDGET_ITEMS).map(({ item, category }) => ({ id: item.id, name: item.name, icon: category.icon, type: item.type })),
    days: input.days.map((day) => widgetDay(day, showAmounts, language, t)),
  };
}
