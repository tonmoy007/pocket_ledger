import type { LocalDate } from '@/domain/date/local-date';
import { symbolPrefix } from '@/domain/money/currency';
import { formatAmount, type MoneyFormat } from '@/domain/money/money';
import type { QuickAddOffer } from '@/domain/quick-add/quick-add';
import type { TransactionType } from '@/domain/transaction/transaction';
import { incomeBar, type BarTone } from '@/domain/widgets/income-bar';
import { formatCount } from '@/localization/format';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

/**
 * What the home screen widgets show (D-198 to D-203, D-267), as finished text. The app works it out
 * with the same code as Home; the native side only picks today's entry and draws it.
 */

/** Days prepared in advance, so the widget moves to the new day without the app being opened. */
export const WIDGET_DAYS = 7;
/** Saved Quick add items on the largest Quick add widget. */
export const WIDGET_ITEMS = 3;
const HIDDEN_DIGITS = '••••';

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
  /** One sentence for TalkBack and VoiceOver. */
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
  /** The currency symbol inside `amount`, so the native side can draw it smaller (D-204). */
  readonly symbol: string;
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

function entriesText(count: number, language: MoneyFormat['language'], t: Translate): string {
  if (count === 0) return t('widget.entries.none');
  if (count === 1) return t('widget.entries.one');
  return t('widget.entries.many', { n: formatCount(count, language) });
}

function widgetDay(day: WidgetDayFigures, showAmounts: boolean, moneyFormat: MoneyFormat, t: Translate): WidgetDay {
  const { language, symbol } = moneyFormat;
  const bar = incomeBar(day.monthExpenseMinor, day.monthIncomeMinor);
  const amount = showAmounts ? formatAmount(day.spentMinor, moneyFormat) : `${symbolPrefix(symbol)}${HIDDEN_DIGITS}`;
  const line = showAmounts ? t('widget.month', { amount: formatAmount(day.monthExpenseMinor, moneyFormat) }) : entriesText(day.count, language, t);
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
  readonly moneyFormat: MoneyFormat;
  readonly t: Translate;
}): WidgetSnapshot {
  const { t, moneyFormat, showAmounts } = input;
  return {
    v: 1,
    hidden: !showAmounts,
    symbol: moneyFormat.symbol,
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
    days: input.days.map((day) => widgetDay(day, showAmounts, moneyFormat, t)),
  };
}
