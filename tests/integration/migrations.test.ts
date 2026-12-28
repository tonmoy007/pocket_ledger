import { configureConnection } from '@/db/bootstrap';
import { DatabaseInitError } from '@/db/errors';
import { getSchemaVersion, migrate } from '@/db/migrate';
import { MIGRATIONS, type Migration } from '@/db/migrations';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const EXPECTED_TABLES = [
  'action_logs',
  'balance_snapshots',
  'budget_alerts',
  'budgets',
  'categories',
  'category_groups',
  'derived_cache',
  'entry_categories',
  'habit_rules',
  'helper_stats',
  'insight_dismissals',
  'iou_entries',
  'item_aliases',
  'item_images',
  'item_names',
  'item_purchases',
  'item_shop_notes',
  'items',
  'items_kept_apart',
  'ledger_state',
  'loop_card_state',
  'merchant_aliases',
  'money_places',
  'occasions',
  'parties',
  'pocket_checks',
  'pot_allocations',
  'pot_links',
  'pots',
  'receipt_images',
  'receipt_items',
  'receipt_names',
  'receipts',
  'reconcile_links',
  'recurring_expenses',
  'recurring_occurrences',
  'settings',
  'shop_joins',
  'shop_notes',
  'shop_questions',
  'shopping_items',
  'story_log',
  'transaction_receipts',
  'transaction_tags',
  'transactions',
  'wallet_transfers',
  'wishes',
  'workflow_runs',
];

const EXPECTED_INDEXES = [
  'idx_action_logs_created',
  'idx_action_logs_entity',
  'idx_action_logs_group',
  'idx_budgets_live_target',
  'idx_categories_group',
  'idx_entry_categories_category',
  'idx_habit_rules_one_active',
  'idx_iou_entries_date',
  'idx_iou_entries_money_place',
  'idx_iou_entries_party',
  'idx_iou_entries_transaction',
  'idx_item_aliases_live_key',
  'idx_item_names_item',
  'idx_item_purchases_item',
  'idx_item_purchases_line',
  'idx_item_purchases_row',
  'idx_items_live_builtin',
  'idx_merchant_aliases_live',
  'idx_parties_name_key',
  'idx_pocket_checks_live',
  'idx_pot_links_pot',
  'idx_pots_one_personal',
  'idx_receipt_items_category',
  'idx_receipt_items_receipt',
  'idx_receipt_names_item',
  'idx_reconcile_links_check',
  'idx_recurring_category',
  'idx_recurring_merchant_key',
  'idx_recurring_next_due',
  'idx_recurring_occurrences_open',
  'idx_recurring_occurrences_transaction',
  'idx_shopping_items_one_open',
  'idx_shopping_items_state',
  'idx_transaction_receipts_live_pair',
  'idx_transaction_receipts_receipt',
  'idx_transactions_category',
  'idx_transactions_external_ref',
  'idx_transactions_live_order',
  'idx_transactions_merchant',
  'idx_transactions_merchant_key',
  'idx_transactions_money_place',
  'idx_transactions_receipt',
  'idx_transactions_totals',
  'idx_wallet_transfers_date',
  'idx_wallet_transfers_from',
  'idx_wallet_transfers_to',
  'idx_wishes_state',
  'idx_workflow_runs_status',
  'idx_workflow_runs_workflow',
];

const LATEST = MIGRATIONS.length;
const ALL_VERSIONS = MIGRATIONS.map((migration) => migration.version);

async function namesOf(db: TestDatabase, type: 'table' | 'index'): Promise<string[]> {
  const rows = await db.executor.getAll<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name",
    [type],
  );
  return rows.map((row) => row.name);
}

describe('migrate', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
  });

  afterEach(() => db.close());

  it('creates every table and index on a fresh database', async () => {
    const result = await migrate(db.executor);

    expect(result).toEqual({ fromVersion: 0, toVersion: LATEST, applied: ALL_VERSIONS });
    expect(await namesOf(db, 'table')).toEqual(EXPECTED_TABLES);
    expect(await namesOf(db, 'index')).toEqual(EXPECTED_INDEXES);
  });

  it('creates STRICT tables', async () => {
    await migrate(db.executor);
    const rows = await db.executor.getAll<{ name: string; strict: number }>(
      "SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite_%'",
    );
    expect(rows).toHaveLength(EXPECTED_TABLES.length);
    expect(rows.every((row) => row.strict === 1)).toBe(true);
  });

  it('is a no-op when re-run', async () => {
    await migrate(db.executor);
    const second = await migrate(db.executor);
    expect(second).toEqual({ fromVersion: LATEST, toVersion: LATEST, applied: [] });
  });

  it('upgrades a version 1 database and keeps its rows', async () => {
    await migrate(db.executor, MIGRATIONS.slice(0, 1));
    await db.executor.run(
      `INSERT INTO transactions (id, type, amount_minor, merchant, transaction_date, source, created_at, updated_at)
       VALUES ('tx-old', 'expense', 120000, 'Agora', '2026-12-08', 'manual', ?, ?)`,
      ['2026-12-08T06:00:00.000Z', '2026-12-08T06:00:00.000Z'],
    );

    const result = await migrate(db.executor);

    expect(result).toEqual({ fromVersion: 1, toVersion: LATEST, applied: ALL_VERSIONS.slice(1) });
    const row = await db.executor.getFirst<{ amount_minor: number; merchant: string; merchant_key: string | null }>(
      "SELECT amount_minor, merchant, merchant_key FROM transactions WHERE id = 'tx-old'",
    );
    expect(row).toEqual({ amount_minor: 120000, merchant: 'Agora', merchant_key: null });
  });

  it('rejects a database created by a newer app version', async () => {
    await db.executor.exec('PRAGMA user_version = 99');
    await expect(migrate(db.executor)).rejects.toMatchObject({ code: 'SCHEMA_TOO_NEW' });
  });

  it('rolls back a failing migration and keeps the previous version', async () => {
    await migrate(db.executor);
    const broken: Migration = {
      version: LATEST + 1,
      name: 'broken',
      up: 'CREATE TABLE should_not_exist (id TEXT) STRICT; INSERT INTO missing_table VALUES (1);',
    };

    const error = await migrate(db.executor, [...MIGRATIONS, broken]).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(DatabaseInitError);
    expect(error).toMatchObject({ code: 'MIGRATION_FAILED' });
    expect(await getSchemaVersion(db.executor)).toBe(LATEST);
    expect(await namesOf(db, 'table')).not.toContain('should_not_exist');
  });

  it('rejects non-contiguous migration lists', async () => {
    const gap: Migration = { version: LATEST + 2, name: 'gap', up: 'SELECT 1;' };
    await expect(migrate(db.executor, [...MIGRATIONS, gap])).rejects.toMatchObject({ code: 'MIGRATION_INVALID' });
    expect(await getSchemaVersion(db.executor)).toBe(0);
  });
});
