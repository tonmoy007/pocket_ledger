import type { MoneyPlaceKind } from '@/domain/habit/pocket-check';

export const WALLET_ICON: Readonly<Record<MoneyPlaceKind, string>> = {
  cash: 'cash',
  bkash: 'cellphone',
  nagad: 'cellphone',
  bank: 'bank-outline',
  other: 'wallet-outline',
};
