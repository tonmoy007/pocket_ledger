/**
 * What a backup holds (SRS §16.4, D-54). Every table of the schema is in exactly one of the two
 * lists below; `tests/integration/backup-coverage.test.ts` fails when a migration adds a table to
 * neither. Restoring a backup replaces the backed-up tables and leaves the excluded ones alone.
 */

/** Ledger tables: written to the backup file and replaced on restore. */
export const BACKED_UP_TABLES = [
  'action_logs',
  'balance_snapshots',
  'budget_alerts',
  'budgets',
  'categories',
  'category_groups',
  'insight_dismissals',
  'iou_entries',
  'item_aliases',
  'item_images',
  'item_names',
  'item_purchases',
  'item_shop_notes',
  'items',
  'items_kept_apart',
  'loop_card_state',
  'habit_rules',
  'merchant_aliases',
  'occasions',
  'money_places',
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
] as const;

/**
 * Tables that stay on this device. Emptied in the backup file and kept as they are on restore.
 * The planned ones (`derived_cache`, `installed_models`, D-53, `docs/models.md`) are listed now so the
 * migration that adds them cannot put them in a backup by accident.
 */
export const BACKUP_EXCLUDED_TABLES = {
  /** A counter of writes on this device (D-53). A restore bumps it through the ledger triggers. */
  ledger_state: 'device counter',
  derived_cache: 'rebuilt from the ledger',
  entry_categories: 'worked out from entries and receipts by triggers (D-270)',
  installed_models: 'model files are not in backups',
  workflow_runs: 'run journal of this phone, ids only, cleared after 7 days (D-134)',
  helper_stats: 'counts of helper runs on this phone (D-136)',
} as const;

/**
 * Settings that describe this phone rather than the ledger, such as model switches (SRS §16.4).
 * `ai` holds the helper and workflow switches, the battery cut-off and "Show phone details"
 * (D-126 to D-132). `widgetAmounts` shows money on this phone's home screen, so a restore on another
 * phone starts with it off (D-199). `currencySafetyCopy` points at a file and a key that only this
 * phone has (D-208). `cameraCrop` depends on this phone's screen (D-252). They are left out of the file and kept as they are on restore.
 */
export const DEVICE_ONLY_SETTING_KEYS: readonly string[] = ['ai', 'widgetAmounts', 'currencySafetyCopy', 'cameraCrop'];

export type BackedUpTable = (typeof BACKED_UP_TABLES)[number];
export type ExcludedTable = keyof typeof BACKUP_EXCLUDED_TABLES;

export function isBackedUpTable(name: string): name is BackedUpTable {
  return (BACKED_UP_TABLES as readonly string[]).includes(name);
}

export function isExcludedTable(name: string): name is ExcludedTable {
  return Object.prototype.hasOwnProperty.call(BACKUP_EXCLUDED_TABLES, name);
}
