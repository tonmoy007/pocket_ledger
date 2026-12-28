import type { LocalDate } from '@/domain/date/local-date';
import type { Frequency } from '@/domain/recurring/schedule';
import type { Language } from '@/domain/settings/settings';
import type { TransactionType } from '@/domain/transaction/transaction';
import { formatCount, formatDate } from '@/localization/format';
import type { TranslationKey, TranslationParams } from '@/localization/i18n';

type T = (key: TranslationKey, params?: TranslationParams) => string;

/** "5 Dec" / "৫ ডিসেম্বর": the year is left out for dates in the current year. */
export function shortDate(date: LocalDate, language: Language, today: LocalDate): string {
  const full = formatDate(date, language);
  if (date.slice(0, 4) !== today.slice(0, 4)) return full;
  const cut = full.lastIndexOf(' ');
  return cut > 0 ? full.slice(0, cut) : full;
}

/** "5 Dec" / "৫ ডিসেম্বর" in any year, where only the next days can be meant. */
export function dayMonth(date: LocalDate, language: Language): string {
  return shortDate(date, language, date);
}

/** "due tomorrow, 5 Dec", "due today", "3 days since it was due". */
export function dueText(daysFromToday: number, dueDate: LocalDate, t: T, language: Language, today: LocalDate, type: TransactionType = 'expense'): string {
  const words = billText(type);
  const date = shortDate(dueDate, language, today);
  if (daysFromToday === 0) return t(words.dueToday);
  if (daysFromToday === 1) return t('bills.card.dueTomorrow', { date });
  if (daysFromToday > 1) return t('bills.card.dueIn', { n: formatCount(daysFromToday, language), date });
  if (daysFromToday === -1) return t(words.lateOne);
  return t(words.late, { n: formatCount(-daysFromToday, language) });
}

export function frequencyLabel(frequency: Frequency, intervalDays: number | null, t: T, language: Language): string {
  return frequency === 'custom'
    ? t('bills.frequency.custom', { n: formatCount(intervalDays ?? 0, language) })
    : t(`bills.frequency.${frequency}`);
}

export function perLabel(frequency: Frequency, intervalDays: number | null, t: T, language: Language): string {
  return frequency === 'custom' ? t('bills.per.custom', { n: formatCount(intervalDays ?? 0, language) }) : t(`bills.per.${frequency}`);
}

/** The words that differ between a bill and income that repeats (D-256). */
const TEXT = {
  expense: {
    namePlaceholder: 'bills.editor.name.placeholder',
    merchant: 'bills.editor.merchant',
    nextDue: 'bills.editor.nextDue',
    variableBody: 'bills.editor.variable.body',
    save: 'bills.editor.save',
    usual: 'bills.editor.usual',
    history: 'bills.editor.history',
    historyPaid: 'bills.editor.history.paid',
    historyGone: 'bills.editor.history.paidGone',
    historyLapsed: 'bills.editor.history.lapsed',
    endBody: 'bills.editor.end.body',
    cardLabel: 'bills.card.label',
    paid: 'bills.card.paid',
    paidAmount: 'bills.card.paidAmount',
    paidDifferent: 'bills.card.paidDifferent',
    looksPaid: 'bills.card.looksPaid',
    amountTitle: 'bills.amount.title',
    amountSave: 'bills.amount.save',
    donePaid: 'bills.done.paid',
    doneLinked: 'bills.done.linked',
    dueToday: 'bills.card.dueToday',
    late: 'bills.card.late',
    lateOne: 'bills.card.lateOne',
  },
  income: {
    namePlaceholder: 'bills.editor.name.placeholder.income',
    merchant: 'bills.editor.merchant.income',
    nextDue: 'bills.editor.nextDue.income',
    variableBody: 'bills.editor.variable.body.income',
    save: 'bills.editor.save.income',
    usual: 'bills.editor.usual.income',
    history: 'bills.editor.history.income',
    historyPaid: 'bills.editor.history.received',
    historyGone: 'bills.editor.history.receivedGone',
    historyLapsed: 'bills.editor.history.lapsed.income',
    endBody: 'bills.editor.end.body.income',
    cardLabel: 'bills.card.label.income',
    paid: 'bills.card.received',
    paidAmount: 'bills.card.receivedAmount',
    paidDifferent: 'bills.card.receivedDifferent',
    looksPaid: 'bills.card.looksReceived',
    amountTitle: 'bills.amount.title.income',
    amountSave: 'bills.amount.save.income',
    donePaid: 'bills.done.received',
    doneLinked: 'bills.done.linked.income',
    dueToday: 'bills.card.dueToday.income',
    late: 'bills.card.late.income',
    lateOne: 'bills.card.lateOne.income',
  },
} as const satisfies Record<TransactionType, Record<string, TranslationKey>>;

export function billText(type: TransactionType): (typeof TEXT)[TransactionType] {
  return TEXT[type];
}
