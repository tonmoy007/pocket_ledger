import { addDays, type LocalDate } from '@/domain/date/local-date';

import { RECENT_DAYS, type ItemPrices } from './item-prices';

/** What the last price of an item says beside the usual one (D-312). */
export type PriceMove = 'up' | 'down' | 'same' | 'unknown';

/** An old last price says nothing about now, so only one of the last 60 days counts as up or down. */
export function priceMove(prices: ItemPrices, today: LocalDate): PriceMove {
  if (prices.fromUsualMinor === null || prices.last.date < addDays(today, -RECENT_DAYS)) return 'unknown';
  if (prices.fromUsualMinor === 0) return 'same';
  return prices.fromUsualMinor > 0 ? 'up' : 'down';
}

/** The biggest change for its price first. */
export function byChange(a: ItemPrices, b: ItemPrices): number {
  const part = ({ fromUsualMinor, usualMinor }: ItemPrices) => Math.abs(fromUsualMinor ?? 0) / Math.max(1, usualMinor ?? 1);
  return part(b) - part(a);
}
