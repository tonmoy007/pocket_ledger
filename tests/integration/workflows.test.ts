import { runStartupQueue, STARTUP_BUDGET_MS } from '@/ai/workflows/startup-queue';
import { createWorkflowRunner } from '@/ai/workflows/workflow-runner';
import { configureConnection, initializeSchema } from '@/db/bootstrap';
import { DEFAULT_AI_SETTINGS, type AiSettings } from '@/domain/ai/ai-settings';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

describe('workflow runner, journal and startup queue', () => {
  let db: TestDatabase;
  let now: Date;
  let ids: number;
  let settings: AiSettings;
  const clock = () => now;
  const runner = () => createWorkflowRunner(db.executor, () => `run-${++ids}`, { clock, ai: () => settings });

  beforeEach(async () => {
    db = createTestDatabase();
    now = new Date(2026, 11, 15, 9, 0, 0);
    ids = 0;
    settings = DEFAULT_AI_SETTINGS;
    await configureConnection(db.executor);
    await initializeSchema(db.executor, clock);
  });

  afterEach(() => db.close());

  it('checkpoints a receipt run, and marks it interrupted when the app stopped mid-way', async () => {
    const id = await runner().start('receipt_to_entry', 'after_scan', { photos: ['file:///cache/a.jpg'], attach: false });
    expect(id).toBe('run-1');
    await runner().checkpoint('run-1', 4, 'waiting_user', { photos: ['file:///cache/a-prepared.jpg'], attach: false });
    expect(await runner().sweep()).toBe(1);
    const [resumable] = await runner().resumable();
    expect(resumable).toMatchObject({ id: 'run-1', status: 'interrupted', stepIndex: 4, stepCount: 6, refs: { photos: ['file:///cache/a-prepared.jpg'] } });
    expect(await runner().finish('run-1', 'discarded')).toBe(true);
    expect(await runner().resumable()).toEqual([]);
    expect(await runner().finish('run-1', 'done')).toBe(false);
  });

  it('never offers to resume a scan for an existing entry, or app-open runs', async () => {
    await runner().start('receipt_to_entry', 'after_scan', { photos: ['a'], attach: true });
    await runner().start('bills_check', 'app_open');
    await runner().sweep();
    expect(await runner().resumable()).toEqual([]);
  });

  it('refuses journal references that are not ids', async () => {
    await expect(runner().start('receipt_to_entry', 'after_scan', { note: 'x'.repeat(400) })).rejects.toThrow(RangeError);
  });

  it('does not start a workflow that is switched off or not built', async () => {
    settings = { ...DEFAULT_AI_SETTINGS, workflows: { bills_check: false } };
    expect(await runner().start('bills_check', 'app_open')).toBeNull();
    expect(await runner().start('weekly_story', 'week_start')).toBeNull();
    expect(await runner().runAll('bills_check', 'app_open', [async () => undefined])).toBe('off');
  });

  it('stops a run at a failing step and keeps what it did', async () => {
    expect(await runner().runAll('new_month', 'month_start', [async () => ({ n: 1 }), async () => Promise.reject(new Error('x'))])).toBe('stopped');
    const [run] = await runner().recent(1);
    expect(run).toMatchObject({ status: 'stopped', stepIndex: 1, endedReason: 'step_failed', refs: { n: 1 } });
  });

  it('runs Bills check once a day and New month once a month at start-up', async () => {
    let tick = 0;
    const deps = () => ({
      runner: runner(),
      today: now.toISOString().slice(0, 10),
      now: () => tick,
      findDueBills: async () => ['occ-1', 'occ-2'],
      refreshIdeas: async () => undefined,
      pruneStats: async () => undefined,
    });
    const first = await runStartupQueue(deps());
    expect(first.ran).toEqual(['sweep', 'bills_check', 'new_month', 'prune']);
    expect(first.overBudget).toBe(false);
    const bills = await runner().lastDone('bills_check');
    expect(bills?.refs).toEqual({ due: ['occ-1', 'occ-2'] });

    expect((await runStartupQueue(deps())).ran).toEqual(['sweep', 'prune']);
    now = new Date(2026, 11, 16, 9, 0, 0);
    expect((await runStartupQueue(deps())).ran).toEqual(['sweep', 'bills_check', 'prune']);

    // Over the budget, the rest waits for `later`.
    now = new Date(2027, 0, 2, 9, 0, 0);
    const slow = await runStartupQueue({ ...deps(), now: () => (tick += STARTUP_BUDGET_MS) });
    expect(slow.deferred).toEqual(['bills_check', 'new_month', 'prune']);
    expect(slow.overBudget).toBe(true);
    await slow.later();
    expect((await runner().lastDone('new_month'))?.startedAt.slice(0, 7)).toBe('2027-01');
  });

  it('clears ended runs after 7 days but keeps the last finished run of each workflow', async () => {
    await runner().runAll('bills_check', 'app_open', [async () => undefined]);
    await runner().runAll('bills_check', 'app_open', [async () => undefined]);
    await runner().start('receipt_to_entry', 'after_scan', { photos: ['a'] });
    await runner().sweep();
    now = new Date(2026, 11, 30, 9, 0, 0);
    await runner().prune();
    const left = await db.executor.getAll<{ id: string }>('SELECT id FROM workflow_runs ORDER BY id');
    expect(left).toHaveLength(1);
  });
});
