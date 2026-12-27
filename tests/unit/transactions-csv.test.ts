import { buildTransactionsCsv, csvCell, csvFileName, minorToDecimal, type CsvLabels, type ExportRow } from '@/domain/export/transactions-csv';

const LABELS: CsvLabels = {
  headers: {
    date: 'Date',
    type: 'Type',
    amount: 'Amount',
    currency: 'Currency',
    category: 'Category',
    merchant: 'Merchant',
    description: 'Description',
    notes: 'Notes',
    source: 'Source',
    receipts: 'Receipts',
    id: 'ID',
    wallet: 'Wallet',
    categoryAmounts: 'Category amounts',
  },
  types: { income: 'Income', expense: 'Expense' },
  sources: { manual: 'Typed', voice: 'Voice', receipt: 'Receipt', recurring: 'Bill paid', reconcile: 'Pocket Check', paste: 'Pasted' },
};

const row = (patch: Partial<ExportRow> = {}): ExportRow => ({
  id: 't1',
  transactionDate: '2026-12-10',
  type: 'expense',
  amountMinor: 125050,
  currency: 'BDT',
  categoryLabel: 'Groceries',
  merchant: 'Agora',
  description: null,
  notes: null,
  source: 'manual',
  receiptCount: 0,
  walletName: null,
  categoryAmounts: [],
  ...patch,
});

describe('minorToDecimal', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [50, '0.50'],
    [100, '1.00'],
    [125050, '1250.50'],
    [-125050, '-1250.50'],
    [99_999_999_999, '999999999.99'],
    [Number.MAX_SAFE_INTEGER, '90071992547409.91'],
  ])('%i poisha is %s taka', (minor, text) => {
    expect(minorToDecimal(minor)).toBe(text);
  });

  it('refuses a fraction or an unsafe number', () => {
    expect(() => minorToDecimal(1.5)).toThrow(RangeError);
    expect(() => minorToDecimal(2 ** 60)).toThrow(RangeError);
  });
});

describe('csvCell', () => {
  it.each(['=SUM(A1:A9)', '+880171', '-5', '@cmd', '\tx', '\rx'])('escapes %j so no spreadsheet runs it', (value) => {
    expect(csvCell(value).replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('quotes commas, quotes and line breaks, doubling quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell('=1,2')).toBe('"\'=1,2"');
  });

  it('leaves ordinary text, Bangla and numbers alone', () => {
    expect(csvCell('স্বপ্ন সুপারশপ')).toBe('স্বপ্ন সুপারশপ');
    expect(csvCell('1250.50')).toBe('1250.50');
    expect(csvCell('')).toBe('');
  });
});

describe('buildTransactionsCsv', () => {
  it('writes a BOM, a header, CRLF lines and decimal taka', () => {
    const csv = buildTransactionsCsv(
      [row(), row({ id: 't2', type: 'income', amountMinor: 5, categoryLabel: 'বেতন', merchant: null, source: 'receipt' })],
      LABELS,
    );
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Date,Type,Amount,Currency,Category,Merchant,Description,Notes,Source,Receipts,ID,Wallet,Category amounts',
      '2026-12-10,Expense,1250.50,BDT,Groceries,Agora,,,Typed,0,t1,,',
      '2026-12-10,Income,0.05,BDT,বেতন,,,,Receipt,0,t2,,',
      '',
    ]);
  });

  it('escapes user text in every free-text column', () => {
    const csv = buildTransactionsCsv(
      [row({ merchant: '=HYPERLINK("x")', description: '@here', notes: '-1+1', categoryLabel: '+cat' })],
      LABELS,
    );
    const line = csv.split('\r\n')[1] ?? '';
    expect(line).toContain('\'+cat');
    expect(line).toContain('"\'=HYPERLINK(""x"")"');
    expect(line).toContain("'@here");
    expect(line).toContain("'-1+1");
  });

  it('writes only the header for an empty ledger', () => {
    expect(buildTransactionsCsv([], LABELS).split('\r\n')).toHaveLength(2);
  });

  it('names the file by local date', () => {
    expect(csvFileName('2026-12-10')).toBe('pocketledger-transactions-2026-12-10.csv');
  });
});
