import type { Migration } from './types';

/**
 * Migration 018, the price of an item (D-300, D-302).
 *
 * - `receipt_items.discount_minor`: what the shop took off on the line itself, only when the printed
 *   line total is still without it. The receipt's own totals already count it, so it matters for the
 *   price of the item and nothing else.
 * - `item_purchases.price_checked`: 1 when the user said that an unusual price is of the same kind.
 *
 * Existing rows have neither, and no price changes.
 */
export const itemPrices: Migration = {
  version: 18,
  name: 'item-prices',
  up: `
ALTER TABLE receipt_items ADD COLUMN discount_minor INTEGER CHECK (discount_minor IS NULL OR discount_minor BETWEEN 1 AND 99999999999);
ALTER TABLE item_purchases ADD COLUMN price_checked INTEGER NOT NULL DEFAULT 0 CHECK (price_checked IN (0, 1));
`,
};
