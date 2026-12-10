import { configureConnection, initializeSchema } from '@/db/bootstrap';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createInsightService } from '@/services/insight-service';
import { createTransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

// Tuesday 15 December 2026.
const NOW = new Date(2026, 11, 15, 12, 0, 0);
const clock = () => NOW;

describe('insight service', () => {
  let db: TestDatabase;
  let ids: number;

  async function add(amountMinor: number, transactionDate: string, categoryId = 'cat_food', merchant: string | null = null) {
    const entry: ManualEntryInput = {
      id: `id-${String(++ids).padStart(3, '0')}`,
      type: 'expense',
      amountMinor,
      categoryId,
      transactionDate,
      merchant,
      description: null,
      notes: null,
    };
    await createTransactionService({ db: db.executor, newId: () => `log-${String(++ids)}`, clock }).addManual(entry);
    return entry.id;
  }

  async function receiptFor(entryId: string, lines: { category: string; kind: string | null; minor: number }[]) {
    const receiptId = `r-${entryId}`;
    const at = NOW.toISOString();
    await db.executor.run(`INSERT INTO receipts (id, ocr_status, created_at, updated_at) VALUES (?, 'completed', ?, ?)`, [receiptId, at, at]);
    for (const [index, item] of lines.entries()) {
      await db.executor.run(
        'INSERT INTO receipt_items (id, receipt_id, line_no, name, total_minor, category_id, item_kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [`${receiptId}-${index}`, receiptId, index, 'Item', item.minor, item.category, item.kind, at],
      );
    }
    await db.executor.run('INSERT INTO transaction_receipts (id, transaction_id, receipt_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [`trl-${entryId}`, entryId, receiptId, at, at]);
    return receiptId;
  }

  const service = () => createInsightService(db.executor, () => `dis-${String(++ids)}`, clock);

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    ids = 0;
  });

  afterEach(() => db.close());

  it('says not enough data on an empty ledger and offers nothing', async () => {
    const view = await service().load(0);
    expect(view.memory.patterns.status).toBe('not_enough_data');
    expect(view.insights).toEqual([]);
    expect(view.ideas).toEqual([]);
    expect(await service().home(0)).toBeNull();
  });

  it('flags an unusual entry, leaves out deleted and reconcile entries, and traces it', async () => {
    for (let i = 0; i < 8; i += 1) await add(20_000 + i * 100, `2026-11-${String(1 + i * 3).padStart(2, '0')}`, 'cat_shopping');
    const big = await add(250_000, '2026-12-14', 'cat_shopping');
    const deleted = await add(900_000, '2026-12-13', 'cat_shopping');
    await db.executor.run('UPDATE transactions SET deleted_at = ? WHERE id = ?', [NOW.toISOString(), deleted]);
    const reconcile = await add(800_000, '2026-12-13', 'cat_shopping');
    await db.executor.run("UPDATE transactions SET source = 'reconcile' WHERE id = ?", [reconcile]);

    const home = await service().home(0);
    expect(home?.item).toMatchObject({ type: 'unusual_expense', transactionId: big, amountMinor: 250_000 });
    expect(home?.key).toBe(`memory:unusual:${big}`);
    if (home === null) return;

    const working = await service().working(home.working);
    expect(working.count).toBe(9);
    expect(working.items.map((item) => item.id)).toContain(big);
    expect(working.items.map((item) => item.id)).not.toContain(deleted);
    expect(working.items.map((item) => item.id)).not.toContain(reconcile);
    expect(working.totalMinor).toBe(250_000 + 8 * 20_000 + 2_800);
  });

  it('puts an insight away with Not now, changing no ledger data', async () => {
    for (let i = 0; i < 8; i += 1) await add(20_000, `2026-11-${String(1 + i * 3).padStart(2, '0')}`, 'cat_shopping');
    const big = await add(250_000, '2026-12-14', 'cat_shopping');
    const count = 'SELECT COUNT(*) AS n, SUM(amount_minor) AS total FROM transactions WHERE deleted_at IS NULL';
    const before = await db.executor.getFirst<{ n: number; total: number }>(count);
    await service().dismiss(`memory:unusual:${big}`);
    // The next insight takes the slot.
    expect((await service().home(0))?.item).toMatchObject({ type: 'weekly_spending', direction: 'up' });
    expect(await db.executor.getFirst(count)).toEqual(before);
    await expect(service().dismiss('DROP TABLE x')).rejects.toThrow(RangeError);
  });

  it('finds things hiding inside a receipt, and snoozes the idea for 30 days', async () => {
    const entry = await add(80_000, '2026-12-10', 'cat_food');
    await receiptFor(entry, [
      { category: 'cat_food', kind: 'rice_grains', minor: 20_000 },
      { category: 'cat_household', kind: 'cleaning', minor: 60_000 },
    ]);
    const view = await service().load(0);
    expect(view.ideas.map((idea) => idea.item)).toEqual([expect.objectContaining({ type: 'hidden', categoryId: 'cat_food', insideMinor: 60_000, entryId: entry, entryIds: [entry] })]);
    expect((await service().working(view.ideas[0]!.working)).items.map((item) => item.id)).toEqual([entry]);

    await service().dismiss('idea:hidden:cat_food');
    expect((await service().load(0)).ideas).toEqual([]);
  });

  it('leaves out a receipt shared by two entries', async () => {
    const one = await add(40_000, '2026-12-10', 'cat_food');
    const two = await add(40_000, '2026-12-10', 'cat_food');
    const receiptId = await receiptFor(one, [{ category: 'cat_household', kind: null, minor: 80_000 }]);
    const at = NOW.toISOString();
    await db.executor.run('INSERT INTO transaction_receipts (id, transaction_id, receipt_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['trl-2', two, receiptId, at, at]);
    expect((await service().load(0)).ideas).toEqual([]);
  });

  it('refuses a working that is not valid', async () => {
    await expect(service().working({ type: 'expense', from: '2026-12-10', to: '2026-12-01', categoryIds: null, merchantKey: null, transactionIds: null })).rejects.toThrow();
  });
});
