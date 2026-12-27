import type { useRouter } from 'expo-router';

import type { LocalDate } from '@/domain/date/local-date';
import type { TransactionSource, TransactionType } from '@/domain/transaction/transaction';

export interface ListLink {
  readonly type?: TransactionType;
  /** Leave out for every category. */
  readonly categoryId?: string;
  readonly from?: LocalDate;
  readonly to?: LocalDate;
  readonly source?: TransactionSource;
  readonly moneyPlaceId?: string;
}

/**
 * Opens the Transactions tab filtered to what was tapped (a report bar, a category, a period). The
 * tab checks every parameter again (`filterFromParams`); `at` makes a second tap on the same link
 * apply again after the user changed the filter.
 */
export function openFilteredList(router: ReturnType<typeof useRouter>, link: ListLink): void {
  const params: Record<string, string> = { at: String(Date.now()) };
  for (const [key, value] of Object.entries(link)) {
    if (typeof value === 'string') params[key] = value;
  }
  router.navigate({ pathname: '/transactions', params });
}
