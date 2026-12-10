import { configureConnection, initializeSchema } from '@/db/bootstrap';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createCleanupService } from '@/services/cleanup-service';
import { createTransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

describe('clean-up (purge policy)', () => {
  let db: TestDatabase;
  let now: Date;
  let ids = 0;
  const clock = () => now;

  async function add(transactionDate: string) {
    const entry: ManualEntryInput = { id: `tx-${++ids}`, type: 'expense', amountMinor: 1_000, categoryId: 'cat_food', transactionDate, merchant: null, description: null, notes: null };
    await createTransactionService({ db: db.executor, newId: () => `log-${++ids}`, clock }).addManual(entry);
    return entry.id;
  }
  const softDelete = (id: string, at: string) => db.executor.run('UPDATE transactions SET deleted_at = ? WHERE id = ?', [at, id]);

  beforeEach(async () => {
    db = createTestDatabase();
    now = new Date('2026-06-01T10:00:00.000Z');
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
  });

  afterEach(() => db.close());

  it('removes only entries deleted over 90 days ago that nothing points to, and old history, after the user asks', async () => {
    const live = await add('2026-05-01');
    const old = await add('2026-05-02');
    const recent = await add('2026-05-03');
    const linked = await add('2026-05-04');
    await softDelete(old, '2026-06-02T00:00:00.000Z');
    await softDelete(linked, '2026-06-02T00:00:00.000Z');
    await db.executor.run("INSERT INTO receipts (id, ocr_status, created_at, updated_at) VALUES ('r1', 'completed', ?, ?)", ['2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z']);
    await db.executor.run('INSERT INTO transaction_receipts (id, transaction_id, receipt_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['l1', linked, 'r1', '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z']);

    now = new Date('2026-09-15T10:00:00.000Z');
    await softDelete(recent, '2026-09-01T00:00:00.000Z');
    const service = createCleanupService(db.executor, clock);
    const before = await db.executor.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM transactions');
    const preview = await service.preview();
    expect(preview.entries).toBe(1);
    expect(preview.history).toBeGreaterThan(0);
    // A preview changes nothing.
    expect(await db.executor.getFirst('SELECT COUNT(*) AS n FROM transactions')).toEqual(before);

    expect(await service.cleanUp()).toEqual(preview);
    const left = await db.executor.getAll<{ id: string }>('SELECT id FROM transactions ORDER BY id');
    expect(left.map((row) => row.id).sort()).toEqual([live, recent, linked].sort());
    expect(await service.preview()).toEqual({ entries: 0, links: 0, history: 0 });
  });
});
