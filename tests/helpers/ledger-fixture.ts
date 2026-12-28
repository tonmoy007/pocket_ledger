import type { SqlExecutor, SqlValue } from '@/db/sql-executor';

const NOW = '2026-12-09T10:00:00.000Z';
const CREATED_FIRST = '2026-12-08T10:00:00.000Z';

/**
 * A taka ledger with at least one row in every table that has an amount, and amounts that belong
 * together: receipts with their lines, one receipt on two entries, a settled debt, a Pocket Check and
 * a salary split. Prices are chosen so that converting each on its own would leave sums a cent out.
 */
export async function fillLedger(db: SqlExecutor): Promise<void> {
  const insert = async (tx: SqlExecutor, table: string, rows: readonly Readonly<Record<string, SqlValue>>[]) => {
    for (const row of rows) {
      const columns = Object.keys(row);
      await tx.run(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`, Object.values(row));
    }
  };
  const stamps = { created_at: CREATED_FIRST, updated_at: NOW };
  const entry = (id: string, amount: number, extra: Readonly<Record<string, SqlValue>> = {}) => ({
    id,
    type: 'expense',
    amount_minor: amount,
    category_id: 'cat_groceries',
    transaction_date: '2026-12-05',
    source: 'manual',
    ...stamps,
    ...extra,
  });

  await db.transaction(async (tx) => {
    await insert(tx, 'receipts', [
      // 333.33 + 333.33 + 333.34 = 1000.00; + 50.00 tax - 20.00 discount + 0.50 rounding = 1030.50
      { id: 'r-1', merchant: 'Shwapno', subtotal_minor: 100_000, tax_minor: 5_000, discount_minor: 2_000, rounding_minor: 50, total_minor: 103_050, ocr_status: 'completed', ...stamps },
      { id: 'r-2', merchant: 'Agora', subtotal_minor: null, tax_minor: 1_111, discount_minor: null, rounding_minor: null, total_minor: 20_000, ocr_status: 'completed', ...stamps },
      { id: 'r-3', merchant: 'Old', subtotal_minor: 999, tax_minor: null, discount_minor: null, rounding_minor: null, total_minor: 999, ocr_status: 'completed', deleted_at: NOW, ...stamps },
    ]);
    await insert(tx, 'receipt_items', [
      { id: 'ri-1', receipt_id: 'r-1', line_no: 0, name: 'Rice', quantity: 1, unit_price_minor: 33_333, total_minor: 33_333, discount_minor: 1_000, created_at: NOW },
      { id: 'ri-2', receipt_id: 'r-1', line_no: 1, name: 'Dal', quantity: 1, unit_price_minor: 33_333, total_minor: 33_333, created_at: NOW },
      { id: 'ri-3', receipt_id: 'r-1', line_no: 2, name: 'Oil', quantity: 1, unit_price_minor: 33_334, total_minor: 33_334, created_at: NOW },
      { id: 'ri-4', receipt_id: 'r-2', line_no: 0, name: 'Soap', quantity: null, unit_price_minor: null, total_minor: 7_777, created_at: NOW },
      { id: 'ri-5', receipt_id: 'r-2', line_no: 1, name: 'Tea', quantity: null, unit_price_minor: null, total_minor: 12_223, created_at: NOW },
    ]);
    await insert(tx, 'recurring_expenses', [
      { id: 'b-1', name: 'Rent', amount_minor: 1_500_000, category_id: 'cat_groceries', frequency: 'monthly', start_date: '2026-01-01', next_due_date: '2027-01-01', origin: 'manual', ...stamps },
    ]);
    await insert(tx, 'transactions', [
      entry('t-receipt', 103_050, { source: 'receipt', receipt_id: 'r-1' }),
      entry('t-half-1', 6_667, { source: 'receipt', receipt_id: 'r-2' }),
      entry('t-half-2', 13_333),
      entry('t-credit', 45_678),
      entry('t-tiny', 1),
      entry('t-deleted', 77_777, { deleted_at: NOW }),
      entry('t-income', 1_000_000, { type: 'income', category_id: 'cat_salary' }),
      entry('t-rent', 1_500_000, { source: 'recurring' }),
      entry('t-gap', 12_345, { source: 'reconcile' }),
    ]);
    await insert(tx, 'recurring_occurrences', [{ id: 'o-1', recurring_id: 'b-1', due_date: '2026-12-01', state: 'paid', transaction_id: 't-rent', ...stamps }]);
    await insert(tx, 'transaction_receipts', [
      { id: 'l-1', transaction_id: 't-receipt', receipt_id: 'r-1', amount_minor: null, ...stamps },
      { id: 'l-2', transaction_id: 't-half-1', receipt_id: 'r-2', amount_minor: 6_667, ...stamps },
      { id: 'l-3', transaction_id: 't-half-2', receipt_id: 'r-2', amount_minor: 13_333, ...stamps },
    ]);
    await insert(tx, 'transaction_tags', [{ transaction_id: 't-half-2', worth_it: 1, tagged_at: NOW }]);
    await insert(tx, 'budgets', [{ id: 'bu-1', scope: 'category', category_id: 'cat_groceries', period: 'month', amount_minor: 900_000, ...stamps }]);
    await insert(tx, 'budget_alerts', [{ id: 'al-1', budget_id: 'bu-1', period_from: '2026-12-01', level: 'half', fired_at: NOW }]);
    await insert(tx, 'money_places', [
      { id: 'm-1', name: 'Pocket', kind: 'cash', ...stamps },
      { id: 'm-2', name: 'bKash 1', kind: 'bkash', ...stamps },
      { id: 'm-3', name: 'Bank 1', kind: 'bank', ...stamps },
    ]);
    await insert(tx, 'wallet_transfers', [{ id: 'wt-1', from_place_id: 'm-3', to_place_id: 'm-1', amount_minor: 55_555, transfer_date: '2026-12-06', ...stamps }]);
    await tx.run("UPDATE transactions SET money_place_id = 'm-1' WHERE id IN ('t-credit', 't-tiny')", []);
    await insert(tx, 'pocket_checks', [{ id: 'c-1', as_of_date: '2026-12-04', counted_at: NOW, total_minor: 100_000, expected_minor: 112_345, ...stamps }]);
    await insert(tx, 'balance_snapshots', [
      { id: 's-1', check_id: 'c-1', money_place_id: 'm-1', amount_minor: 33_333, created_at: NOW },
      { id: 's-2', check_id: 'c-1', money_place_id: 'm-2', amount_minor: 76_667, created_at: NOW },
      { id: 's-3', check_id: 'c-1', money_place_id: 'm-3', amount_minor: -10_000, created_at: NOW },
    ]);
    await insert(tx, 'reconcile_links', [{ transaction_id: 't-gap', check_id: 'c-1', created_at: NOW }]);
    await insert(tx, 'pots', [
      { id: 'p-1', name: 'Bills jar', kind: 'bills', ...stamps },
      { id: 'p-2', name: 'Eid jar', kind: 'occasion', target_minor: 2_000_000, target_date: '2027-03-01', ...stamps },
      { id: 'p-3', name: 'Rest', kind: 'custom', ...stamps },
    ]);
    await insert(tx, 'pot_links', [{ id: 'pl-1', pot_id: 'p-1', recurring_id: 'b-1', created_at: NOW }]);
    await insert(tx, 'pot_allocations', [
      { id: 'pa-1', pot_id: 'p-1', income_transaction_id: 't-income', amount_minor: 333_333, income_amount_minor: 1_000_000, created_at: NOW },
      { id: 'pa-2', pot_id: 'p-2', income_transaction_id: 't-income', amount_minor: 666_667, income_amount_minor: 1_000_000, created_at: NOW },
      { id: 'pa-3', pot_id: 'p-3', income_transaction_id: 't-income', amount_minor: 0, income_amount_minor: 1_000_000, created_at: NOW },
    ]);
    await insert(tx, 'parties', [
      { id: 'pt-1', name: 'Rahim', name_key: 'rahim', ...stamps },
      { id: 'pt-2', name: 'Karim Store', name_key: 'karim store', kind: 'shop', ...stamps },
    ]);
    const debt = { entry_date: '2026-12-03', ...stamps };
    await insert(tx, 'iou_entries', [
      // Settled: 1000.00 lent, back in three parts.
      { id: 'i-1', party_id: 'pt-1', kind: 'lent', amount_minor: 100_000, ...debt },
      { id: 'i-2', party_id: 'pt-1', kind: 'repaid_to_me', amount_minor: 33_333, ...debt },
      { id: 'i-3', party_id: 'pt-1', kind: 'repaid_to_me', amount_minor: 33_333, ...debt },
      { id: 'i-4', party_id: 'pt-1', kind: 'repaid_to_me', amount_minor: 33_334, ...debt },
      // Open: 456.78 on credit, 100.01 paid back.
      { id: 'i-5', party_id: 'pt-2', kind: 'shop_credit', amount_minor: 45_678, transaction_id: 't-credit', ...debt },
      { id: 'i-6', party_id: 'pt-2', kind: 'repaid_by_me', amount_minor: 10_001, ...debt },
    ]);
    await insert(tx, 'wishes', [{ id: 'w-1', name: 'Headphones', amount_minor: 350_000, added_on: '2026-12-01', ...stamps }]);
    const rule = { category_id: 'cat_food', starts_on: '2026-12-01', ends_on: '2026-12-07', ...stamps };
    await insert(tx, 'habit_rules', [
      { id: 'h-1', rule_type: 'weekly_cap', cap_minor: 50_000, status: 'ended', ...rule },
      { id: 'h-2', rule_type: 'no_spend_day', cap_minor: null, previous_id: 'h-1', ...rule },
    ]);
    await insert(tx, 'story_log', [{ id: 'st-1', week_from: '2026-11-29', fact_keys: '[]', rule_id: 'h-1', shown_at: NOW, updated_at: NOW }]);
    await insert(tx, 'action_logs', [{ id: 'a-1', entity_type: 'transaction', entity_id: 't-tiny', action_type: 'create', new_data: '{"amountMinor":1}', created_at: NOW }]);
    await insert(tx, 'item_aliases', [{ id: 'ia-1', alias_key: 'chal', category_id: 'cat_groceries', ...stamps }]);
    await insert(tx, 'items', [
      { id: 'it-1', builtin_key: null, name: 'Rice', ...stamps },
      { id: 'it-2', builtin_key: null, name: 'Tea', ...stamps },
    ]);
    await insert(tx, 'shopping_items', [
      { id: 'sh-1', item_id: 'it-1', expected_minor: 34_000, state: 'open', ...stamps },
      { id: 'sh-2', item_id: 'it-2', state: 'cleared', ...stamps },
    ]);
    await insert(tx, 'item_purchases', [
      { id: 'pu-1', item_id: 'it-1', bought_on: '2026-12-05', paid_minor: 32_333, source: 'receipt', receipt_item_id: 'ri-1', ...stamps },
      { id: 'pu-2', item_id: 'it-2', bought_on: '2026-12-05', source: 'tick', shopping_item_id: 'sh-2', ...stamps },
    ]);
    const quickAdd = [{ id: 'q-1', name: 'Tea', type: 'expense', categoryId: 'cat_food', defaultAmountMinor: 1_500, description: null, notes: null }];
    await insert(tx, 'settings', [
      { key: 'shoppingBudgetMinor', value: '200000', updated_at: NOW },
      { key: 'openingBalance', value: JSON.stringify({ amountMinor: 5_000_000, date: '2026-01-01' }), updated_at: NOW },
      { key: 'quickAddItems', value: JSON.stringify(quickAdd), updated_at: NOW },
      { key: 'weekStart', value: '"saturday"', updated_at: NOW },
    ]);
  });
}

/** Every row of every table, for "exactly as it was" comparisons. Device-only rows and counters are left out. */
export async function dumpLedger(db: SqlExecutor, tables: readonly string[], deviceOnlyKeys: readonly string[]): Promise<Record<string, unknown[]>> {
  const dump: Record<string, unknown[]> = {};
  for (const table of tables) {
    const rows = await db.getAll<Record<string, unknown>>(`SELECT rowid, * FROM ${table} ORDER BY rowid`);
    // Rows of `settings` are compared by key: a restore writes them in another order.
    dump[table] =
      table === 'settings'
        ? rows
            .filter((row) => !deviceOnlyKeys.includes(String(row.key)))
            .map(({ key, value }) => ({ key, value }))
            .sort((a, b) => String(a.key).localeCompare(String(b.key)))
        : rows;
  }
  return dump;
}
