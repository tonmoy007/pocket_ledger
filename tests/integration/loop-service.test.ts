import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { createLoopService, LoopError, type LoopService } from '@/services/loop-service';
import { createTransactionService, TransactionSaveError, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const HASH = 'a'.repeat(64);

/** SRS §17 M7 (H3) and M6 (H2) acceptance, on real SQL. */
describe('loop service (H3 and H2, SRS §23)', () => {
  let db: TestDatabase;
  let now: Date;
  let ids: number;
  let loop: LoopService;
  let transactions: TransactionService;

  const clock = () => now;
  const newId = () => `id-${++ids}`;
  const at = (date: string, time = '12:00:00') => {
    now = new Date(`${date}T${time}`);
  };
  const count = async (sql: string, params: (string | number | null)[] = []) => (await db.executor.getFirst<{ n: number }>(sql, params))?.n ?? -1;
  const ledgerTotals = async () =>
    db.executor.getFirst<{ income: number; expense: number }>(
      "SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount_minor END), 0) AS income, COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_minor END), 0) AS expense FROM transactions WHERE deleted_at IS NULL",
      [],
    );

  let entries = 0;
  async function expense(amountMinor: number, date: string, extra: Record<string, unknown> = {}) {
    const id = `tx-${++entries}`;
    await transactions.addManual({ id, type: 'expense', amountMinor, categoryId: 'cat_food', transactionDate: date, merchant: null, description: null, notes: null, ...extra });
    return id;
  }

  beforeEach(async () => {
    db = createTestDatabase();
    ids = 0;
    entries = 0;
    at('2026-12-10');
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    loop = createLoopService({ db: db.executor, newId, clock });
    transactions = createTransactionService({ db: db.executor, newId, clock });
  });

  afterEach(() => db.close());

  describe('Baki Khata', () => {
    it('never counts lending or borrowing as spending or income', async () => {
      await loop.recordIou({ id: 'i1', kind: 'lent', partyId: null, partyName: 'Rahim', amountMinor: 50_000, date: '2026-12-01', note: null });
      await loop.recordIou({ id: 'i2', kind: 'borrowed', partyId: null, partyName: 'rahim ', amountMinor: 20_000, date: '2026-12-02', note: null });
      expect(await count('SELECT COUNT(*) AS n FROM transactions')).toBe(0);
      expect(await ledgerTotals()).toEqual({ income: 0, expense: 0 });
      const overview = await loop.baki();
      expect(overview.balances).toHaveLength(1);
      expect(overview.totals).toEqual({ owedToMeMinor: 50_000, iOweMinor: 20_000, shopCreditMinor: 0 });
    });

    it('refuses a repayment above what is open, and undoes a record', async () => {
      await loop.recordIou({ id: 'i1', kind: 'lent', partyId: null, partyName: 'Rahim', amountMinor: 10_000, date: '2026-12-01', note: null });
      const partyId = (await loop.baki()).balances[0]?.party.id ?? '';
      await expect(loop.recordIou({ id: 'i2', kind: 'repaid_to_me', partyId, partyName: null, amountMinor: 10_001, date: '2026-12-05', note: null })).rejects.toMatchObject({ code: 'MORE_THAN_OPEN' });
      await expect(loop.recordIou({ id: 'i3', kind: 'repaid_by_me', partyId, partyName: null, amountMinor: 1, date: '2026-12-05', note: null })).rejects.toMatchObject({ code: 'NOTHING_OPEN' });
      const { undoGroupId } = await loop.recordIou({ id: 'i4', kind: 'repaid_to_me', partyId, partyName: null, amountMinor: 4_000, date: '2026-12-05', note: null });
      expect((await loop.party(partyId)).balance.owesMe.openMinor).toBe(6_000);
      await loop.undo(undoGroupId);
      expect((await loop.party(partyId)).balance.owesMe.openMinor).toBe(10_000);
    });

    it('deletes one record with Undo, but not a loan that was partly paid back (D-255)', async () => {
      await loop.recordIou({ id: 'i1', kind: 'lent', partyId: null, partyName: 'Rahim', amountMinor: 10_000, date: '2026-12-01', note: null });
      const partyId = (await loop.baki()).balances[0]?.party.id ?? '';
      await loop.recordIou({ id: 'i2', kind: 'repaid_to_me', partyId, partyName: null, amountMinor: 4_000, date: '2026-12-05', note: null });
      await expect(loop.deleteIou('i1')).rejects.toMatchObject({ code: 'HAS_REPAYMENTS' });
      const { undoGroupId } = await loop.deleteIou('i2');
      expect((await loop.party(partyId)).balance.owesMe.openMinor).toBe(10_000);
      await expect(loop.deleteIou('i2')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await loop.undo(undoGroupId);
      expect((await loop.party(partyId)).balance.owesMe.openMinor).toBe(6_000);
      await expect(loop.undo(undoGroupId)).rejects.toMatchObject({ code: 'CANNOT_UNDO' });
    });

    it('refuses a future date and a bad amount', async () => {
      await expect(loop.recordIou({ id: 'i1', kind: 'lent', partyId: null, partyName: 'A', amountMinor: 1, date: '2026-12-11', note: null })).rejects.toBeInstanceOf(LoopError);
      await expect(loop.recordIou({ id: 'i1', kind: 'lent', partyId: null, partyName: 'A', amountMinor: 0.5, date: '2026-12-01', note: null })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    });

    it('records shop credit as an expense with a payable that leaves with it and comes back on undo', async () => {
      const id = await expense(30_000, '2026-12-09', { merchant: 'Karim Store', shopCredit: true });
      const overview = await loop.baki();
      expect(overview.totals.shopCreditMinor).toBe(30_000);
      expect(overview.balances[0]?.party.kind).toBe('shop');
      expect(await ledgerTotals()).toEqual({ income: 0, expense: 30_000 });

      const updatedAt = (await db.executor.getFirst<{ updated_at: string }>('SELECT updated_at FROM transactions WHERE id = ?', [id]))?.updated_at ?? '';
      const { undoId } = await transactions.delete(id, updatedAt);
      expect((await loop.baki()).totals.shopCreditMinor).toBe(0);
      await transactions.undo(undoId);
      expect((await loop.baki()).totals.shopCreditMinor).toBe(30_000);
    });

    it('needs a shop name for shop credit, and only on an expense', async () => {
      await expect(expense(1_000, '2026-12-09', { shopCredit: true })).rejects.toBeInstanceOf(TransactionSaveError);
      await expect(
        transactions.addManual({ id: 'x', type: 'income', amountMinor: 1, categoryId: 'cat_salary', transactionDate: '2026-12-09', merchant: 'Shop', description: null, notes: null, shopCredit: true }),
      ).rejects.toBeInstanceOf(TransactionSaveError);
    });
  });

  describe('Paste-a-Message', () => {
    it('saves a pasted entry with its reference hash only, and finds it again', async () => {
      const id = await expense(125_000, '2026-12-08', { pasted: true, externalRefHash: HASH, merchant: 'Shwapno' });
      const row = await db.executor.getFirst<{ source: string; external_ref_hash: string }>('SELECT source, external_ref_hash FROM transactions WHERE id = ?', [id]);
      expect(row).toEqual({ source: 'paste', external_ref_hash: HASH });
      expect(await transactions.findPasted(HASH)).toMatchObject({ id, date: '2026-12-08' });
      expect(await transactions.findPasted('not-a-hash')).toBeNull();
    });

    it('takes no message text and no hash without a paste', async () => {
      await expect(expense(1_000, '2026-12-08', { pasted: true, messageText: 'Payment Tk 10.00' })).rejects.toBeInstanceOf(TransactionSaveError);
      await expect(expense(1_000, '2026-12-08', { externalRefHash: HASH })).rejects.toBeInstanceOf(TransactionSaveError);
      await expect(expense(1_000, '2026-12-08', { pasted: true, externalRefHash: 'ABC' })).rejects.toBeInstanceOf(TransactionSaveError);
    });
  });

  describe('Dokan / Ghor', () => {
    it('stores the sphere, household by default', async () => {
      const home = await expense(1_000, '2026-12-08');
      const shop = await expense(2_000, '2026-12-08', { sphere: 'business' });
      const spheres = await db.executor.getAll<{ id: string; sphere: string }>('SELECT id, sphere FROM transactions ORDER BY id', []);
      expect(spheres).toEqual([
        { id: home, sphere: 'household' },
        { id: shop, sphere: 'business' },
      ]);
    });
  });

  describe('48-Ghonta List', () => {
    it('keeps a wish out of every total and asks about it two days later, once', async () => {
      await loop.addWish({ id: 'w1', name: 'Headphones', amountMinor: 350_000, note: null });
      expect(await count('SELECT COUNT(*) AS n FROM transactions')).toBe(0);
      const context = { weekStart: 6, storyDay: 5, worthItCard: false, dailyMinor: 50_000, pots: [] } as const;
      expect(await loop.nextCard(context)).toBeNull();
      at('2026-12-12');
      const card = await loop.nextCard(context);
      expect(card).toMatchObject({ kind: 'wish', wish: { id: 'w1' }, equivalents: [{ kind: 'days', days: 7 }] });
      await loop.answerWish('w1', 'not_now');
      expect(await loop.nextCard(context)).toBeNull();
    });

    it('marks a wish bought only with a saved entry', async () => {
      await loop.addWish({ id: 'w1', name: 'Shoes', amountMinor: 1_000, note: null });
      await expect(loop.markWishBought('w1', 'missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      const id = await expense(1_000, '2026-12-10');
      await loop.markWishBought('w1', id);
      expect((await loop.wishes()).done[0]).toMatchObject({ id: 'w1', state: 'bought', transactionId: id });
    });
  });

  describe('Nijer Niyom', () => {
    it('never makes a rule about an essential', async () => {
      await expect(loop.startRule({ id: 'r1', ruleType: 'weekly_cap', categoryId: 'cat_healthcare', merchant: null, capMinor: 10_000, startsOn: '2026-12-10' })).rejects.toMatchObject({ code: 'ESSENTIAL' });
    });

    it('runs one rule at a time and counts the held days', async () => {
      await loop.startRule({ id: 'r1', ruleType: 'daily_cap', categoryId: 'cat_food', merchant: null, capMinor: 50_000, startsOn: '2026-12-08' });
      await expect(loop.startRule({ id: 'r2', ruleType: 'daily_cap', categoryId: 'cat_food', merchant: null, capMinor: 1, startsOn: '2026-12-08' })).rejects.toMatchObject({ code: 'RULE_ACTIVE' });
      await expense(60_000, '2026-12-09');
      await expense(10_000, '2026-12-10');
      const view = await loop.rule();
      expect(view.progress).toMatchObject({ daysSoFar: 3, keptDays: 2, finished: false });
      at('2026-12-15');
      await loop.endRule('keep');
      expect((await loop.rule()).rule).toMatchObject({ startsOn: '2026-12-15', status: 'active' });
    });
  });

  describe('Occasions', () => {
    it('are off by default and their dates are editable', async () => {
      const { list } = await loop.occasions();
      expect(list.map((item) => item.occasion.bundledKey)).toEqual(expect.arrayContaining(['eid_ul_fitr', 'eid_ul_adha', 'pohela_boishakh', 'school_year']));
      expect(list.every((item) => !item.occasion.enabled)).toBe(true);
      await loop.setBundledEnabled('eid_ul_fitr', true);
      const eid = (await loop.occasions()).list.find((item) => item.occasion.bundledKey === 'eid_ul_fitr');
      expect(eid?.occasion.enabled).toBe(true);
      await loop.setOccasionDate(eid?.occasion.id ?? '', '2027-03-11');
      expect((await loop.occasions()).list.find((item) => item.occasion.bundledKey === 'eid_ul_fitr')?.next).toBe('2027-03-11');
    });

    it('creates a fund pot with a target, undone in one step', async () => {
      await loop.setBundledEnabled('eid_ul_fitr', true);
      const eid = (await loop.occasions()).list.find((item) => item.occasion.bundledKey === 'eid_ul_fitr');
      const occasionId = eid?.occasion.id ?? '';
      const start = await loop.fundStart(occasionId);
      expect(start.cost).toBeNull();
      const { undoGroupId } = await loop.createFund({ occasionId, potId: 'pot-eid', targetMinor: 1_000_000, date: start.next }, 'Eid');
      expect(await count("SELECT COUNT(*) AS n FROM pots WHERE id = 'pot-eid' AND target_minor = 1000000")).toBe(1);
      await loop.undo(undoGroupId);
      expect((await loop.occasions()).list.find((item) => item.occasion.id === occasionId)?.occasion.potId ?? null).toBeNull();
    });
  });

  describe('Shaptahik Golpo', () => {
    it('shows no story in a quiet week', async () => {
      expect(await loop.story(6)).toMatchObject({ status: 'not_enough' });
    });
  });

  describe('How am I doing', () => {
    it('says not enough data on a new ledger', async () => {
      const view = await loop.how();
      for (const signal of [view.coverage, view.planning, view.preparedness, view.worth, view.runway]) expect(signal.status).toBe('not_enough_data');
    });
  });

  describe('Worth it?', () => {
    it('tags only an expense, and changes no amount', async () => {
      const id = await expense(5_000, '2026-12-09');
      await loop.tag(id, true);
      expect(await count('SELECT COUNT(*) AS n FROM transaction_tags WHERE transaction_id = ? AND worth_it = 1', [id])).toBe(1);
      await expect(loop.tag('missing', false)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await ledgerTotals()).toEqual({ income: 0, expense: 5_000 });
    });
  });
});
