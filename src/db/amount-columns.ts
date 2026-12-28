/**
 * Every column that holds an amount of money (D-207). Converting a ledger rewrites all of them and
 * "Start fresh" empties all of them, so a column missing here would leave old money behind:
 * `tests/integration/currency-change.test.ts` fails when a migration adds a `*_minor` column that is not
 * listed. Amounts also live in three settings: `openingBalance`,
 * `quickAddItems` and `shoppingBudgetMinor`.
 */
export const AMOUNT_COLUMNS = {
  balance_snapshots: ['amount_minor'],
  budgets: ['amount_minor'],
  habit_rules: ['cap_minor'],
  iou_entries: ['amount_minor'],
  item_purchases: ['paid_minor'],
  pocket_checks: ['total_minor', 'expected_minor'],
  pot_allocations: ['amount_minor', 'income_amount_minor'],
  pots: ['target_minor'],
  receipt_items: ['unit_price_minor', 'total_minor', 'discount_minor'],
  receipts: ['subtotal_minor', 'tax_minor', 'discount_minor', 'rounding_minor', 'total_minor'],
  recurring_expenses: ['amount_minor'],
  shopping_items: ['expected_minor'],
  transaction_receipts: ['amount_minor'],
  transactions: ['amount_minor'],
  wallet_transfers: ['amount_minor'],
  wishes: ['amount_minor'],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** Amounts that triggers work out again whenever the ones above change (D-270). Never converted or emptied by hand. */
export const DERIVED_AMOUNT_COLUMNS = ['entry_categories.amount_minor'] as const;

export type AmountTable = keyof typeof AMOUNT_COLUMNS;

/** Tables whose rows name their currency. */
export const CURRENCY_COLUMN_TABLES = ['receipts', 'recurring_expenses', 'transactions'] as const;

/** Each amount column once, as `[table, column]`. */
export const AMOUNT_COLUMN_LIST: readonly (readonly [AmountTable, string])[] = (Object.keys(AMOUNT_COLUMNS) as AmountTable[]).flatMap(
  (table) => AMOUNT_COLUMNS[table].map((column) => [table, column] as const),
);
