import { createCategorySuggester } from '@/ai/category/category-suggester';
import type { ModelAccess } from '@/ai/helpers/run-helper';
import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { DEFAULT_AI_SETTINGS } from '@/domain/ai/ai-settings';
import type { ManualEntryInput } from '@/domain/transaction/manual-entry';
import { createLedgerService } from '@/services/ledger-service';
import { createTransactionService, type TransactionService } from '@/services/transaction-service';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const START = new Date(2026, 11, 9, 12, 0, 0).getTime();
let n = 0;

function entry(overrides: Partial<ManualEntryInput>): ManualEntryInput {
  n += 1;
  return {
    id: `tx-${n}`,
    type: 'expense',
    amountMinor: 10000,
    categoryId: 'cat_food',
    transactionDate: '2026-12-09',
    merchant: null,
    description: null,
    notes: null,
    ...overrides,
  };
}

describe('category suggester on real SQL', () => {
  let db: TestDatabase;
  let transactions: TransactionService;
  let tick = 0;
  const clock = () => new Date(START + 1000 * tick++);

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    let logs = 0;
    transactions = createTransactionService({ db: db.executor, newId: () => `log-${++logs}`, clock });
  });

  afterEach(() => db.close());

  it('learns a payee from confirmed entries, matching however the payee is written', async () => {
    await transactions.addManual(entry({ merchant: 'AGORA LTD', categoryId: 'cat_groceries' }));
    await transactions.addManual(entry({ merchant: 'Agora', categoryId: 'cat_groceries' }));
    const [top] = await createCategorySuggester(db.executor).suggest({ type: 'expense', merchant: 'agora.', description: '' });
    expect(top).toEqual({ categoryId: 'cat_groceries', confidence: 'high', reason: { kind: 'payee', count: 2, total: 2 } });
  });

  it('ignores deleted entries, other types and hidden categories', async () => {
    await transactions.addManual(entry({ merchant: 'Karim Store', categoryId: 'cat_groceries' }));
    await transactions.addManual(entry({ merchant: 'Karim Store', categoryId: 'cat_groceries' }));
    const ledger = createLedgerService(db.executor, clock);
    for (const id of [`tx-${n - 1}`, `tx-${n}`]) {
      const detail = await ledger.getTransaction(id);
      if (detail === null) throw new Error('missing');
      await transactions.delete(id, detail.updatedAt);
    }
    await transactions.addManual(entry({ merchant: 'Karim Store', type: 'income', categoryId: 'cat_other' }));
    const found = await createCategorySuggester(db.executor).suggest({ type: 'expense', merchant: 'Karim Store', description: '' });
    expect(found).toEqual([]);
  });

  it('learns words from descriptions once there is enough history', async () => {
    for (const description of ['napa for fever', 'napa extend', 'seclo']) {
      await transactions.addManual(entry({ description, categoryId: 'cat_healthcare' }));
    }
    for (const description of ['lunch', 'dinner']) await transactions.addManual(entry({ description }));
    const [top] = await createCategorySuggester(db.executor).suggest({ type: 'expense', merchant: '', description: 'Napa' });
    expect(top).toMatchObject({ categoryId: 'cat_healthcare', confidence: 'medium', reason: { kind: 'similar', word: 'napa' } });
  });

  it('forget() picks up entries saved after the first suggestion', async () => {
    const suggester = createCategorySuggester(db.executor);
    for (let i = 0; i < 5; i += 1) await transactions.addManual(entry({ description: 'dinner' }));
    expect(await suggester.suggest({ type: 'expense', merchant: '', description: 'gym' })).toEqual([]);
    for (let i = 0; i < 3; i += 1) await transactions.addManual(entry({ description: 'gym', categoryId: 'cat_healthcare' }));
    expect(await suggester.suggest({ type: 'expense', merchant: '', description: 'gym' })).toEqual([]);
    suggester.forget();
    expect((await suggester.suggest({ type: 'expense', merchant: '', description: 'gym' }))[0]?.categoryId).toBe('cat_healthcare');
  });

  it('runs as a helper: counted, and silent when helpers are off (entry works by hand as before)', async () => {
    await transactions.addManual(entry({ merchant: 'Agora', categoryId: 'cat_groceries' }));
    const on = createCategorySuggester(db.executor, { clock });
    expect((await on.suggest({ type: 'expense', merchant: 'Agora', description: '' }))[0]?.categoryId).toBe('cat_groceries');
    const stats = await db.executor.getAll<{ helper_id: string; runs: number }>('SELECT helper_id, runs FROM helper_stats');
    expect(stats).toEqual([{ helper_id: 'category_suggester', runs: 1 }]);

    const off = createCategorySuggester(db.executor, { clock, ai: () => ({ ...DEFAULT_AI_SETTINGS, helpersOn: false }) });
    expect(await off.suggest({ type: 'expense', merchant: 'Agora', description: '' })).toEqual([]);
    const one = createCategorySuggester(db.executor, { clock, ai: () => ({ ...DEFAULT_AI_SETTINGS, helpers: { category_suggester: { on: false, mode: 'rules_only' } } }) });
    expect(await one.suggest({ type: 'expense', merchant: 'Agora', description: '' })).toEqual([]);
  });
});

describe('category suggester with the on-device model (D-162)', () => {
  let db: TestDatabase;
  let transactions: TransactionService;
  let tick = 0;
  const clock = () => new Date(START + 1000 * tick++);
  const asked: string[] = [];
  const model = (text: string | null): ModelAccess => ({
    availability: async () => 'ready',
    complete: async (request) => {
      asked.push(request.user);
      return text === null ? null : { text, promptTokens: 80, outputTokens: 5, tokensPerSecond: 30 };
    },
  });

  beforeEach(async () => {
    asked.length = 0;
    db = createTestDatabase();
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
    let logs = 0;
    transactions = createTransactionService({ db: db.executor, newId: () => `log-${++logs}`, clock });
  });

  afterEach(() => db.close());

  it('asks the model only when the rules find nothing, and offers its pick as a medium suggestion', async () => {
    const suggester = createCategorySuggester(db.executor, { model: model('{"pick":1}') });
    const found = await suggester.suggest({ type: 'expense', merchant: 'Zxqv Corner', description: '' });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('Payee: Zxqv Corner');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ confidence: 'medium', reason: { kind: 'model' } });
  });

  it('keeps the rules answer without asking the model when the rules have one', async () => {
    await transactions.addManual(entry({ merchant: 'Agora', categoryId: 'cat_groceries' }));
    const found = await createCategorySuggester(db.executor, { model: model('{"pick":0}') }).suggest({ type: 'expense', merchant: 'Agora', description: '' });
    expect(found[0]).toMatchObject({ categoryId: 'cat_groceries', reason: { kind: 'payee' } });
    expect(asked).toEqual([]);
  });

  it('shows nothing for a model answer outside the list, and never asks for Bangla', async () => {
    expect(await createCategorySuggester(db.executor, { model: model('{"pick":99}') }).suggest({ type: 'expense', merchant: 'Zxqv', description: '' })).toEqual([]);
    expect(await createCategorySuggester(db.executor, { model: model(null) }).suggest({ type: 'expense', merchant: 'Zxqv', description: '' })).toEqual([]);
    asked.length = 0;
    await createCategorySuggester(db.executor, { model: model('{"pick":0}') }).suggest({ type: 'expense', merchant: '', description: 'জ্ঝক্ষ' });
    expect(asked).toEqual([]);
  });
});
