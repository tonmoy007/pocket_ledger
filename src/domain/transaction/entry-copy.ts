import { addDays, type LocalDate } from '@/domain/date/local-date';
import { nextDueOnOrAfter } from '@/domain/recurring/schedule';

import { amountInputText } from './manual-entry';
import type { TransactionDetail, TransactionListItem } from './transaction';

/**
 * Whether an entry can be made again or repeated (D-255, D-256). What a Pocket Check recorded is
 * money nobody could name, so there is nothing to repeat.
 */
export function canCopyEntry(entry: Pick<TransactionListItem, 'source'>): boolean {
  return entry.source !== 'reconcile';
}

/** Route parameters that open a new entry filled like this one, dated today. Items typed by hand come along; receipts and references stay with the original. */
export function addAgainParams(entry: Pick<TransactionDetail, 'type' | 'amountMinor' | 'categoryId' | 'merchant' | 'description' | 'notes' | 'sphere' | 'moneyPlace'> & Partial<Pick<TransactionDetail, 'id' | 'receipts'>>): Record<string, string> {
  return {
    type: entry.type,
    amount: amountInputText(entry.amountMinor),
    ...(entry.categoryId === null ? {} : { categoryId: entry.categoryId }),
    ...(entry.merchant === null ? {} : { merchant: entry.merchant }),
    ...(entry.description === null ? {} : { description: entry.description }),
    ...(entry.notes === null ? {} : { notes: entry.notes }),
    ...(entry.sphere === undefined ? {} : { sphere: entry.sphere }),
    ...(entry.moneyPlace === null ? {} : { moneyPlaceId: entry.moneyPlace.id }),
    ...(entry.id !== undefined && (entry.receipts ?? []).some((receipt) => receipt.typed) ? { itemsFrom: entry.id } : {}),
  };
}

/**
 * Route parameters that open the repeat form filled from an entry: monthly to begin with, next due
 * on the entry's day of the month, never today or before, since this one is already recorded.
 * `fallbackName` is the category, for an entry with no payee and no description.
 */
export function repeatParams(
  entry: Pick<TransactionListItem, 'type' | 'amountMinor' | 'categoryId' | 'merchant' | 'description' | 'transactionDate'>,
  fallbackName: string,
  today: LocalDate,
): Record<string, string> {
  return {
    prefill: '1',
    from: 'entry',
    type: entry.type,
    name: (entry.description ?? entry.merchant ?? fallbackName).slice(0, 60),
    amountMinor: String(entry.amountMinor),
    frequency: 'monthly',
    nextDueDate: nextAfterEntry({ frequency: 'monthly', intervalDays: null }, entry.transactionDate, today),
    lastDate: entry.transactionDate,
    ...(entry.categoryId === null ? {} : { categoryId: entry.categoryId }),
    ...(entry.merchant === null ? {} : { merchant: entry.merchant.slice(0, 100) }),
  };
}

/** The next time something last done on `lastDate` is due, after today and after that date itself. */
export function nextAfterEntry(
  every: Pick<Parameters<typeof nextDueOnOrAfter>[0], 'frequency' | 'intervalDays'>,
  lastDate: LocalDate,
  today: LocalDate,
): LocalDate {
  const after = lastDate > today ? lastDate : today;
  return nextDueOnOrAfter({ ...every, anchor: lastDate }, addDays(after, 1));
}
