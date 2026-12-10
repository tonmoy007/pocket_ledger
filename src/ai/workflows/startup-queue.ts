import type { LocalDate } from '@/domain/date/local-date';

import type { RunRefs, WorkflowRunner } from './workflow-runner';

/** D-133: the startup queue's own work after unlock, on the reference phone. */
export const STARTUP_BUDGET_MS = 250;

export interface StartupDeps {
  readonly runner: WorkflowRunner;
  readonly today: LocalDate;
  /** Milliseconds, monotonic enough for a duration. */
  readonly now: () => number;
  /** Bills check, step 1: ids of the open due dates (cards only, D-79). */
  readonly findDueBills: () => Promise<readonly string[]>;
  /** New month, step 2: refreshes the ideas so the month's first look is ready. */
  readonly refreshIdeas: () => Promise<void>;
  readonly pruneStats: () => Promise<void>;
}

export interface StartupReport {
  /** Time spent before Home was handed back, in ms. */
  readonly ms: number;
  readonly overBudget: boolean;
  readonly interrupted: number;
  readonly ran: readonly string[];
  /** Work moved after the budget, run by `later`. */
  readonly deferred: readonly string[];
  later(): Promise<void>;
}

/**
 * The startup queue (D-133): rules only, no model load. In order: mark runs the app stopped in
 * as interrupted (for the resume card), then the app-open workflows when due (Bills check once a
 * day, New month once a month), then housekeeping. Anything left when the 250 ms budget is spent
 * waits for `later`, which the caller runs after Home is on screen. A failure never blocks start-up.
 */
export async function runStartupQueue(deps: StartupDeps): Promise<StartupReport> {
  const started = deps.now();
  const ran: string[] = [];
  const deferred: { readonly name: string; readonly due: () => Promise<boolean>; readonly work: () => Promise<unknown> }[] = [];
  const interrupted = await deps.runner.sweep().catch(() => 0);
  ran.push('sweep');

  const tasks: { readonly name: string; readonly due: () => Promise<boolean>; readonly work: () => Promise<unknown> }[] = [
    {
      name: 'bills_check',
      due: async () => ((await deps.runner.lastDone('bills_check'))?.startedAt.slice(0, 10) ?? '') < deps.today,
      work: () =>
        deps.runner.runAll('bills_check', 'app_open', [
          async (): Promise<RunRefs> => ({ due: [...(await deps.findDueBills())].slice(0, 20) }),
          // Card order: the rules order of Home stays (card orderer, rules path).
          async () => undefined,
        ]),
    },
    {
      name: 'new_month',
      due: async () => ((await deps.runner.lastDone('new_month'))?.startedAt.slice(0, 7) ?? '') < deps.today.slice(0, 7),
      work: () => deps.runner.runAll('new_month', 'month_start', [async () => undefined, deps.refreshIdeas]),
    },
    { name: 'prune', due: async () => true, work: () => Promise.all([deps.runner.prune(), deps.pruneStats()]) },
  ];

  for (const task of tasks) {
    if (deps.now() - started >= STARTUP_BUDGET_MS) {
      deferred.push(task);
      continue;
    }
    try {
      if (await task.due()) {
        await task.work();
        ran.push(task.name);
      }
    } catch {
      // Start-up carries on; the task runs again next time.
    }
  }
  const ms = Math.max(0, deps.now() - started);
  return {
    ms,
    overBudget: ms > STARTUP_BUDGET_MS,
    interrupted,
    ran,
    deferred: deferred.map((task) => task.name),
    async later() {
      for (const task of deferred) {
        try {
          if (await task.due()) await task.work();
        } catch {
          // Runs again at the next start.
        }
      }
    },
  };
}
