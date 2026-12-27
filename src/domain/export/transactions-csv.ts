import type { TransactionSource, TransactionType } from '@/domain/transaction/transaction';

/**
 * CSV export of transactions (SRS §16.4): UTF-8, one row per live transaction, amounts as decimal
 * taka derived from integer poisha with string operations, and every cell that a spreadsheet would
 * run as a formula escaped. Pure: the caller supplies rows and labels.
 */

export interface ExportRow {
  readonly id: string;
  readonly transactionDate: string;
  readonly type: TransactionType;
  readonly amountMinor: number;
  readonly currency: string;
  /** Already localized by the caller (default categories are translated by id). */
  readonly categoryLabel: string;
  readonly merchant: string | null;
  readonly description: string | null;
  readonly notes: string | null;
  readonly source: TransactionSource;
  /** Live receipts linked to the entry (D-99). */
  readonly receiptCount: number;
  /** The wallet that paid or got the money (D-262); null when not set. */
  readonly walletName: string | null;
  /** What its receipt items count under each category (D-270), largest first; empty when it counts whole. */
  readonly categoryAmounts: readonly { readonly label: string; readonly amountMinor: number }[];
}

export interface CsvLabels {
  readonly headers: {
    readonly date: string;
    readonly type: string;
    readonly amount: string;
    readonly currency: string;
    readonly category: string;
    readonly merchant: string;
    readonly description: string;
    readonly notes: string;
    readonly source: string;
    readonly receipts: string;
    readonly id: string;
    readonly wallet: string;
    readonly categoryAmounts: string;
  };
  readonly types: Readonly<Record<TransactionType, string>>;
  readonly sources: Readonly<Record<TransactionSource, string>>;
}

/** Excel needs the byte order mark to read UTF-8 (Bangla) instead of the local code page. */
export const CSV_BOM = '﻿';
const LINE_END = '\r\n';

/** Cells starting with these are run as formulas by Excel, LibreOffice or Google Sheets (OWASP CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** "125050" poisha → "1250.50". Exact for every safe integer, with no floating point. */
export function minorToDecimal(minor: number): string {
  if (!Number.isSafeInteger(minor)) {
    throw new RangeError('Amount must be a safe integer number of poisha');
  }
  const digits = String(Math.abs(minor)).padStart(3, '0');
  return `${minor < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * One cell: text a spreadsheet would treat as a formula gets a leading apostrophe, and a cell with a
 * comma, quote or line break is quoted with its quotes doubled (RFC 4180).
 */
export function csvCell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function line(cells: readonly string[]): string {
  return cells.map(csvCell).join(',');
}

/** The whole file, BOM included. Rows are written in the order given. */
export function buildTransactionsCsv(rows: readonly ExportRow[], labels: CsvLabels): string {
  const h = labels.headers;
  const out: string[] = [
    line([h.date, h.type, h.amount, h.currency, h.category, h.merchant, h.description, h.notes, h.source, h.receipts, h.id, h.wallet, h.categoryAmounts]),
  ];
  for (const row of rows) {
    out.push(
      line([
        row.transactionDate,
        labels.types[row.type],
        minorToDecimal(row.amountMinor),
        row.currency,
        row.categoryLabel,
        row.merchant ?? '',
        row.description ?? '',
        row.notes ?? '',
        labels.sources[row.source],
        String(row.receiptCount),
        row.id,
        // New columns go last, so a sheet made from an earlier export keeps its columns.
        row.walletName ?? '',
        row.categoryAmounts.map((part) => `${part.label} ${minorToDecimal(part.amountMinor)}`).join('; '),
      ]),
    );
  }
  return `${CSV_BOM}${out.join(LINE_END)}${LINE_END}`;
}

/** `pocketledger-transactions-2026-12-10.csv`. The date is the user's local date. */
/** `pocketledger-transactions-2026-12-10.csv`, or `…-2026-12-01-to-2026-12-31.csv` for a report's period. */
export function csvFileName(localDate: string, range?: { readonly from: string; readonly to: string }): string {
  if (range !== undefined) return `pocketledger-transactions-${range.from}-to-${range.to}.csv`;
  return `pocketledger-transactions-${localDate}.csv`;
}
