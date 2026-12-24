import { CURRENCY_CODES, currencyCodeSchema, DEFAULT_CURRENCY, type CurrencyCode } from '@/domain/money/currency';

import type { SqlExecutor } from '../sql-executor';

const KNOWN_CODES = CURRENCY_CODES.map((code) => `'${code}'`).join(', ');

/**
 * A ledger's currency code as a SQL expression: the setting, or the code on the newest entry when the
 * setting is missing or damaged (a backup from before D-204 has none), or taka. `schema` is a fixed
 * name, never input.
 */
export function ledgerCurrencySql(schema: 'main' | 'pl_backup' = 'main'): string {
  return `COALESCE(
    (SELECT code FROM (SELECT CASE WHEN json_valid(value) THEN json_extract(value, '$.code') END AS code FROM ${schema}.settings WHERE key = 'currency') WHERE code IN (${KNOWN_CODES})),
    (SELECT currency FROM ${schema}.transactions WHERE currency IN (${KNOWN_CODES}) ORDER BY rowid DESC LIMIT 1),
    '${DEFAULT_CURRENCY.code}')`;
}

/**
 * For the `currency` column of a new row (D-206). Read in the same statement, so a row can never be
 * written in another currency than the ledger's, whatever a screen still holds.
 */
export const LEDGER_CURRENCY_SQL = ledgerCurrencySql();

/** The ledger's one currency; every saved amount is in it. */
export async function readLedgerCurrency(db: SqlExecutor): Promise<CurrencyCode> {
  const row = await db.getFirst<{ code: unknown }>(`SELECT ${LEDGER_CURRENCY_SQL} AS code`);
  const parsed = currencyCodeSchema.safeParse(row?.code);
  return parsed.success ? parsed.data : DEFAULT_CURRENCY.code;
}
