import { readLedgerCurrency } from '@/db/repositories/ledger-currency';
import { createInsightRepository } from '@/db/repositories/insight-repository';
import { createLimitRepository } from '@/db/repositories/limit-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { Weekday } from '@/domain/dashboard/dashboard';
import { addDays, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { HIDDEN_DAYS, IDEA_SNOOZE_DAYS, MAX_IDEAS, findIdeas, ideaKey, monthBack, type Idea } from '@/domain/insights/ideas';
import { MEMORY_LOOKBACK_DAYS, computeMemory, homeInsight, insightKey, type Insight, type MemorySnapshot } from '@/domain/insights/spending-memory';
import { workingForIdea, workingForInsight, workingSchema, type Working } from '@/domain/insights/working';
import type { TransactionListItem } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { createDerivedCache, type DerivedCache } from './derived-cache';

/** How many entries a working screen lists; the count and total cover all of them. */
export const WORKING_LIST_LIMIT = 50;

/** A figure with its "Not now" key and the entries it was read from. */
export interface Traced<T> {
  readonly item: T;
  readonly key: string;
  readonly working: Working;
}

export interface InsightView {
  readonly memory: MemorySnapshot;
  /** The insights not put away, in the snapshot's order. */
  readonly insights: readonly Traced<Insight>[];
  /** Up to three ideas not put away in the last 30 days (D-111). */
  readonly ideas: readonly Traced<Idea>[];
}

export interface WorkingResult {
  readonly items: readonly TransactionListItem[];
  readonly count: number;
  readonly totalMinor: number;
}

export interface InsightService {
  load(weekStart: Weekday): Promise<InsightView>;
  /** The one insight for Home's Spending Memory slot, or null. */
  home(weekStart: Weekday): Promise<Traced<Insight> | null>;
  /** "Not now" on an insight or an idea; changes no ledger data. */
  dismiss(key: string): Promise<void>;
  /** The entries behind a figure, so it opens its working in one tap. */
  working(working: Working): Promise<WorkingResult>;
}

interface Snapshot {
  readonly memory: MemorySnapshot;
  readonly ideas: readonly Traced<Idea>[];
}

function traceInsight(insight: Insight): Traced<Insight> {
  return { item: insight, key: insightKey(insight), working: workingForInsight(insight) };
}

/**
 * Spending Memory and the ideas (SRS §9.3 A, B, E; D-111). Computed on demand from confirmed, live
 * entries and cached per ledger version and day (D-53). Dismissals are kept in
 * `insight_dismissals`; nothing here writes the ledger.
 */
export function createInsightService(
  db: SqlExecutor,
  newId: () => string,
  clock: Clock = systemClock,
  cache: DerivedCache = createDerivedCache(db, clock),
): InsightService {
  const repository = createInsightRepository(db);
  const limits = createLimitRepository(db);
  const transactions = createTransactionRepository(db);

  async function compute(today: LocalDate, weekStart: Weekday): Promise<Snapshot> {
    const [expenses, firstExpenseDate, categories, live] = await Promise.all([
      repository.expensesBetween(addDays(today, -MEMORY_LOOKBACK_DAYS), today),
      repository.firstExpenseDate(),
      repository.categoryFacts(),
      limits.listLive(),
    ]);
    const linesFrom = [monthBack(today, 2).from, addDays(today, -HIDDEN_DAYS)].sort()[0] ?? today;
    const receiptLines = await repository.receiptLines(linesFrom, today);
    const currency = await readLedgerCurrency(db);
    const memory = computeMemory({ currency, today, weekStart, expenses, firstExpenseDate, categories });
    const ideas = findIdeas({
      currency,
      today,
      expenses,
      firstExpenseDate,
      categories,
      limitedCategoryIds: new Set(live.filter((limit) => limit.scope === 'category').map((limit) => limit.targetId)),
      limitedGroupIds: new Set(live.filter((limit) => limit.scope === 'group').map((limit) => limit.targetId)),
      receiptLines,
    });
    return { memory, ideas: ideas.map((idea) => ({ item: idea, key: ideaKey(idea), working: workingForIdea(idea, categories) })) };
  }

  async function snapshot(weekStart: Weekday): Promise<Snapshot> {
    const today = toLocalDate(clock());
    return cache.get(`insights:${weekStart}`, () => compute(today, weekStart));
  }

  async function load(weekStart: Weekday): Promise<InsightView> {
    const { memory, ideas } = await snapshot(weekStart);
    const snoozeFrom = new Date(clock().getTime() - IDEA_SNOOZE_DAYS * 86_400_000);
    const [memoryDismissed, ideasDismissed] = await Promise.all([
      repository.dismissedSince('memory:', null),
      repository.dismissedSince('idea:', toUtcTimestamp(snoozeFrom)),
    ]);
    return {
      memory,
      insights: memory.insights.filter((insight) => !memoryDismissed.has(insightKey(insight))).map(traceInsight),
      ideas: ideas.filter((idea) => !ideasDismissed.has(idea.key)).slice(0, MAX_IDEAS),
    };
  }

  return {
    load,

    async home(weekStart) {
      const { memory } = await snapshot(weekStart);
      const dismissed = await repository.dismissedSince('memory:', null);
      const found = homeInsight(memory.insights, dismissed);
      return found === null ? null : traceInsight(found);
    },

    async dismiss(key) {
      if (!/^(memory|idea):[\w:.-]{1,120}$/.test(key)) throw new RangeError('Not an insight key');
      await repository.dismiss(newId(), key, toUtcTimestamp(clock()));
    },

    async working(working) {
      const parsed = workingSchema.parse(working);
      return transactions.listWorking(parsed, WORKING_LIST_LIMIT);
    },
  };
}
