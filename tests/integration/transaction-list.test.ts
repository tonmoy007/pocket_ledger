import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createTransactionRepository, escapeLike } from '@/db/repositories/transaction-repository';
import { makeSampleEntries } from '@/dev/sample-entries';
import { manualEntryInputSchema, type ManualEntryInput } from '@/domain/transaction/manual-entry';
import {
  ALL_TRANSACTIONS,
  NO_FILTER,
  PAGE_SIZE,
  cursorAfter,
  type TransactionCursor,
  type TransactionFilter,
  type TransactionQuery,
} from '@/domain/transaction/transaction-query';
import type { TransactionListItem } from '@/domain/transaction/transaction';
import { createLedgerService } from '@/services/ledger-service';
import { createTransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = new Date(2026, 11, 8, 12, 0, 0);
const TODAY = '2026-12-08';

describe('transaction list: pages, filters and totals', () => {
  let db: TestDatabase;
  let entries: ManualEntryInput[];
  let ids: number;

  const newId = () => `id-${String(++ids).padStart(4, '0')}`;
  const repository = () => createTransactionRepository(db.executor);

  async function everyPage(query: TransactionQuery, size: number): Promise<{ items: TransactionListItem[]; pages: number }> {
    const items: TransactionListItem[] = [];
    let cursor: TransactionCursor | null = null;
    let pages = 0;
    do {
      const page = await repository().listPage(query, cursor, size);
      items.push(...page.items);
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 100);
    return { items, pages };
  }

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, () => NOW);
    ids = 0;
    entries = makeSampleEntries(75, TODAY, newId);
    // Several entries saved in the same millisecond, as a fast import would: only the id orders them.
    let tick = 0;
    const service = createTransactionService({
      db: db.executor,
      newId,
      clock: () => new Date(NOW.getTime() + Math.floor(tick++ / 3)),
    });
    for (const entry of entries) await service.addManual(entry);
  });

  afterEach(() => db.close());

  it('makes valid, varied sample entries', () => {
    expect(entries.every((entry) => manualEntryInputSchema.safeParse(entry).success)).toBe(true);
    expect(entries.every((entry) => entry.transactionDate <= TODAY)).toBe(true);
    expect(new Set(entries.map((entry) => entry.type))).toEqual(new Set(['income', 'expense']));
    expect(new Set(entries.map((entry) => entry.transactionDate)).size).toBeGreaterThan(30);
    expect(makeSampleEntries(5, TODAY, () => 'x')).toEqual(makeSampleEntries(5, TODAY, () => 'x'));
  });

  it('pages through every entry once, in list order', async () => {
    const { items, pages } = await everyPage(ALL_TRANSACTIONS, PAGE_SIZE);
    expect(pages).toBe(3);
    expect(items).toHaveLength(75);
    expect(new Set(items.map((item) => item.id)).size).toBe(75);

    const sorted = [...items].sort(
      (a, b) =>
        b.transactionDate.localeCompare(a.transactionDate) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    );
    expect(items.map((item) => item.id)).toEqual(sorted.map((item) => item.id));
  });

  it('gives the same rows whatever the page size', async () => {
    const big = await everyPage(ALL_TRANSACTIONS, 100);
    for (const size of [1, 7, 30]) {
      expect((await everyPage(ALL_TRANSACTIONS, size)).items.map((item) => item.id)).toEqual(big.items.map((item) => item.id));
    }
  });

  it('does not skip or repeat rows after an entry is added between pages', async () => {
    const first = await repository().listPage(ALL_TRANSACTIONS, null, PAGE_SIZE);
    await createTransactionService({ db: db.executor, newId, clock: () => NOW }).addManual({
      ...entries[0],
      id: 'late-entry',
      transactionDate: TODAY,
    } as ManualEntryInput);
    const last = first.items[first.items.length - 1];
    if (!last) throw new Error('empty page');
    const rest = await repository().listPage(ALL_TRANSACTIONS, cursorAfter(last), 100);
    const seen = [...first.items, ...rest.items].map((item) => item.id);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(75);
  });

  it('filters by type, category, dates and text, and totals what matches', async () => {
    const query = (patch: Partial<TransactionQuery>): TransactionQuery => ({ ...ALL_TRANSACTIONS, ...patch });
    const checks: { query: TransactionQuery; expected: ManualEntryInput[] }[] = [
      { query: query({ type: 'income' }), expected: entries.filter((entry) => entry.type === 'income') },
      { query: query({ categoryId: 'cat_groceries' }), expected: entries.filter((entry) => entry.categoryId === 'cat_groceries') },
      {
        query: query({ from: '2026-11-01', to: '2026-11-30' }),
        expected: entries.filter((entry) => entry.transactionDate >= '2026-11-01' && entry.transactionDate <= '2026-11-30'),
      },
      {
        query: query({ search: 'pathao' }),
        expected: entries.filter((entry) => entry.merchant?.toLowerCase().includes('pathao')),
      },
      {
        query: query({ type: 'expense', search: 'sample' }),
        expected: entries.filter((entry) => entry.type === 'expense' && entry.description === 'Sample entry'),
      },
    ];

    for (const { query: q, expected } of checks) {
      expect(expected.length).toBeGreaterThan(0);
      const { items } = await everyPage(q, 20);
      expect(items.map((item) => item.id).sort()).toEqual(expected.map((entry) => entry.id).sort());
      const summary = await repository().summarize(q);
      expect(summary).toEqual({
        count: expected.length,
        expenseMinor: expected.filter((entry) => entry.type === 'expense').reduce((sum, entry) => sum + entry.amountMinor, 0),
        incomeMinor: expected.filter((entry) => entry.type === 'income').reduce((sum, entry) => sum + entry.amountMinor, 0),
      });
    }
  });

  it('matches Bangla text, and treats % and _ in the search as plain characters', async () => {
    const bangla = entries.filter((entry) => entry.merchant !== null && /[\u0980-\u09FF]/.test(entry.merchant));
    expect(bangla.length).toBeGreaterThan(0);
    const word = bangla[0]?.merchant?.split(' ')[0] ?? '';
    const { items } = await everyPage({ ...ALL_TRANSACTIONS, search: word }, 100);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.merchant?.includes(word))).toBe(true);

    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
    expect((await repository().listPage({ ...ALL_TRANSACTIONS, search: '%' }, null, 100)).items).toEqual([]);
    expect((await repository().listPage({ ...ALL_TRANSACTIONS, search: '_' }, null, 100)).items).toEqual([]);
  });

  it('leaves out deleted entries everywhere', async () => {
    const target = entries[0];
    if (!target) throw new Error('no entries');
    await db.executor.run('UPDATE transactions SET deleted_at = ? WHERE id = ?', [NOW.toISOString(), target.id]);
    const { items } = await everyPage(ALL_TRANSACTIONS, 50);
    expect(items.map((item) => item.id)).not.toContain(target.id);
    expect((await repository().summarize(ALL_TRANSACTIONS)).count).toBe(74);
  });

  it('serves the screen through the ledger service', async () => {
    const ledger = createLedgerService(db.executor, () => NOW);
    const filter: TransactionFilter = { ...NO_FILTER, period: 'this_month', type: 'expense' };
    const first = await ledger.listTransactions(filter, null);
    expect(first.items.length).toBeLessThanOrEqual(PAGE_SIZE);
    expect(first.items.every((item) => item.type === 'expense' && item.transactionDate >= '2026-12-01')).toBe(true);
    const summary = await ledger.summarizeTransactions(filter);
    expect(summary.incomeMinor).toBe(0);
    expect(summary.count).toBe(
      entries.filter((entry) => entry.type === 'expense' && entry.transactionDate >= '2026-12-01').length,
    );
    await expect(ledger.listTransactions(NO_FILTER, { transactionDate: 'yesterday', createdAt: 'x', id: 'y' })).rejects.toThrow();
  });
});
