import { readLedgerCurrency } from '@/db/repositories/ledger-currency';
import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createLimitRepository, type LimitTarget } from '@/db/repositories/limit-repository';
import { createLineCategoryRepository } from '@/db/repositories/line-category-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import type { CategoryAmount } from '@/domain/lines/category-parts';
import { currentPeriod, type Weekday } from '@/domain/dashboard/dashboard';
import { toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { USUAL_PERIODS } from '@/domain/limits/alert-levels';
import {
  levelToFire,
  limitInputSchema,
  meterPreview,
  meterTone,
  pastPeriods,
  percentOf,
  projectedMinor,
  reachedLevels,
  usualLimit,
  type AlertLevel,
  type Limit,
  type LimitPeriod,
  type LimitScope,
  type MeterPreview,
  type MeterTone,
  type PeriodRange,
  type UsualResult,
} from '@/domain/limits/limits';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { UndoError } from './transaction-service';

/**
 * Limits and their alerts (D-113 to D-118). Every figure is computed here from live, confirmed
 * expense entries; nothing here blocks or changes an entry. Alerts are cards in the app only.
 */

export type LimitErrorCode = 'INVALID_INPUT' | 'NOT_FOUND' | 'CHANGED_ELSEWHERE' | 'ALREADY_SET';

export class LimitError extends Error {
  readonly code: LimitErrorCode;

  constructor(code: LimitErrorCode) {
    super(`Limit change refused: ${code}`);
    this.name = 'LimitError';
    this.code = code;
  }
}

export interface LimitStatus {
  readonly limit: Limit;
  readonly range: PeriodRange;
  readonly spentMinor: number;
  readonly percent: number;
  readonly tone: MeterTone;
  /** Where the period ends at today's pace; null before the pace day. */
  readonly projectedMinor: number | null;
}

export interface LimitMeter extends MeterPreview {
  readonly limit: Limit;
  readonly range: PeriodRange;
}

export interface LimitCard {
  readonly limit: Limit;
  readonly level: AlertLevel;
  readonly range: PeriodRange;
  readonly spentMinor: number;
  readonly percent: number;
  /** How far past the limit; 0 when within. */
  readonly pastByMinor: number;
  readonly projectedMinor: number | null;
}

export interface LimitService {
  /** Every live limit with this period's spend. */
  list(weekStart: Weekday): Promise<LimitStatus[]>;
  find(id: string): Promise<Limit | null>;
  /** Live limits without spend, for ticks in Reports. */
  listLimits(): Promise<Limit[]>;
  /** The live limit on this target and period, if any. */
  findFor(scope: LimitScope, targetId: string, period: LimitPeriod): Promise<Limit | null>;
  /** The suggested start (D-114), or "not enough data yet". */
  usual(target: LimitTarget, period: LimitPeriod, weekStart: Weekday): Promise<UsualResult>;
  save(input: unknown): Promise<{ readonly limitId: string }>;
  remove(id: string): Promise<{ readonly undoId: string }>;
  undoRemove(undoId: string): Promise<void>;
  /** The meters an expense counting `parts`, dated `date`, would move: limits on its categories, then on their groups, month before week. */
  meters(request: MeterRequest): Promise<LimitMeter[]>;
  /**
   * Records levels newly reached this period (each fires once per limit per period, D-116) and
   * returns the one card to show on Home: the strongest fired level not yet put away.
   */
  homeCard(weekStart: Weekday): Promise<LimitCard | null>;
  /** "Keep it" or "Hide till next period": puts away this period's card for the limit. */
  putAway(limitId: string, periodFrom: LocalDate): Promise<void>;
}

export interface MeterRequest {
  readonly date: LocalDate;
  /** What it counts under each category (D-270); one part for an entry that counts whole. */
  readonly parts: readonly CategoryAmount[];
  /** What it counts as saved, when editing, so it is not counted twice. */
  readonly saved?: { readonly date: LocalDate; readonly parts: readonly CategoryAmount[] };
  readonly weekStart: Weekday;
}

export interface LimitServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
}

const LEVEL_RANK: Readonly<Record<AlertLevel, number>> = { half: 1, pace: 2, close: 3, reached: 4 };

function targetOf(limit: Limit): LimitTarget {
  return { scope: limit.scope, targetId: limit.targetId };
}

export function createLimitService(deps: LimitServiceDeps): LimitService {
  const clock = deps.clock ?? systemClock;
  const now = () => toUtcTimestamp(clock());
  const today = () => toLocalDate(clock());

  const statusOf = async (db: SqlExecutor, limit: Limit, weekStart: Weekday, day: LocalDate): Promise<LimitStatus> => {
    const range = currentPeriod(limit.period, day, weekStart);
    const spentMinor = await createLimitRepository(db).spent(targetOf(limit), range.from, range.to);
    const percent = percentOf(spentMinor, limit.amountMinor);
    return { limit, range, spentMinor, percent, tone: meterTone(percent), projectedMinor: projectedMinor(spentMinor, range, day, limit.period) };
  };

  return {
    async list(weekStart) {
      const day = today();
      const limits = await createLimitRepository(deps.db).listLive();
      const statuses: LimitStatus[] = [];
      for (const limit of limits) statuses.push(await statusOf(deps.db, limit, weekStart, day));
      return statuses;
    },

    find: (id) => createLimitRepository(deps.db).findLive(id),
    listLimits: () => createLimitRepository(deps.db).listLive(),
    findFor: (scope, targetId, period) => createLimitRepository(deps.db).findLiveFor(scope, targetId, period),

    async usual(target, period, weekStart) {
      const repository = createLimitRepository(deps.db);
      // No suggested limit for an essential (D-116); the user can still type one.
      if (target.scope === 'category' && (await createCategoryRepository(deps.db).spendClassOf(target.targetId)) === 'essential') {
        return { status: 'essential' };
      }
      const range = currentPeriod(period, today(), weekStart);
      const periods = pastPeriods(period, range, USUAL_PERIODS[period]);
      const totals: number[] = [];
      for (const past of periods) totals.push(await repository.spent(target, past.from, past.to));
      const first = periods[0];
      if (first === undefined) return { status: 'not_enough_data' };
      return usualLimit(totals, first.to, await repository.firstExpenseDate(), await readLedgerCurrency(deps.db));
    },

    async save(input) {
      const parsed = limitInputSchema.safeParse(input);
      if (!parsed.success) throw new LimitError('INVALID_INPUT');
      const data = parsed.data;
      const at = now();
      await deps.db.transaction(async (tx) => {
        const repository = createLimitRepository(tx);
        if (data.scope === 'category') {
          const category = await createCategoryRepository(tx).findActiveById(data.targetId);
          if (category === null || category.type === 'income') throw new LimitError('NOT_FOUND');
        } else if ((await createLineCategoryRepository(tx).findGroup(data.targetId)) === null || data.targetId === 'grp_earnings') {
          throw new LimitError('NOT_FOUND');
        }
        const limit = { id: data.id, scope: data.scope, targetId: data.targetId, period: data.period, amountMinor: data.amountMinor, alerts: data.alerts };
        const clash = await repository.findLiveFor(data.scope, data.targetId, data.period);
        if (data.expectedUpdatedAt === null) {
          if (clash !== null && clash.id !== data.id) throw new LimitError('ALREADY_SET');
          if (clash?.id === data.id) return;
          await repository.insert(limit, at);
          await createActionLogRepository(tx).insert(
            { id: deps.newId(), entityType: 'budget', entityId: data.id, actionType: 'create', previous: null, next: { limit } },
            at,
          );
          return;
        }
        const current = await repository.findLive(data.id);
        if (current === null) throw new LimitError('NOT_FOUND');
        if (current.updatedAt !== data.expectedUpdatedAt) throw new LimitError('CHANGED_ELSEWHERE');
        if (current.scope !== data.scope || current.targetId !== data.targetId) throw new LimitError('INVALID_INPUT');
        if (clash !== null && clash.id !== data.id) throw new LimitError('ALREADY_SET');
        await repository.update(limit, at);
        await createActionLogRepository(tx).insert(
          { id: deps.newId(), entityType: 'budget', entityId: data.id, actionType: 'update', previous: { limit: current }, next: { limit } },
          at,
        );
      });
      return { limitId: data.id };
    },

    async remove(id) {
      const at = now();
      return deps.db.transaction(async (tx) => {
        const repository = createLimitRepository(tx);
        const current = await repository.findLive(id);
        if (current === null) throw new LimitError('NOT_FOUND');
        await repository.setDeleted(id, at, at);
        const undoId = deps.newId();
        await createActionLogRepository(tx).insert(
          { id: undoId, entityType: 'budget', entityId: id, actionType: 'delete', previous: { limit: current }, next: { deletedAt: at } },
          at,
        );
        return { undoId };
      });
    },

    async undoRemove(undoId) {
      const at = now();
      await deps.db.transaction(async (tx) => {
        const logs = createActionLogRepository(tx);
        const log = await logs.findById(undoId);
        if (!log || log.entityType !== 'budget' || log.actionType !== 'delete') throw new UndoError('NOT_FOUND');
        if (log.undoneAt !== null) throw new UndoError('ALREADY_UNDONE');
        const repository = createLimitRepository(tx);
        const stored = await repository.findAny(log.entityId);
        if (stored === null || stored.deletedAt === null) throw new UndoError('CANNOT_UNDO');
        // A new limit on the same target and period was set since: keep the new one.
        if ((await repository.findLiveFor(stored.scope, stored.targetId, stored.period)) !== null) throw new UndoError('CANNOT_UNDO');
        await repository.setDeleted(stored.id, null, at);
        await logs.markUndone(undoId, at);
      });
    },

    async meters({ date, parts, saved, weekStart }) {
      const repository = createLimitRepository(deps.db);
      const limits = await repository.listLive();
      if (limits.length === 0) return [];
      const groups = await createLineCategoryRepository(deps.db).categoryGroups();
      const counted = (limit: Limit, amounts: readonly CategoryAmount[]) =>
        amounts.filter(({ categoryId }) =>
          limit.scope === 'group'
            ? limit.targetId === groups.get(categoryId)
            : limit.targetId === categoryId || (limit.targetId === 'cat_other' && categoryId === 'cat_untracked'),
        );
      const sum = (amounts: readonly CategoryAmount[]) => amounts.reduce((total, part) => total + part.amountMinor, 0);
      const matching = limits
        .filter((limit) => counted(limit, parts).length > 0)
        .sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'category' ? -1 : 1) || (a.period === b.period ? 0 : a.period === 'month' ? -1 : 1));
      const meters: LimitMeter[] = [];
      for (const limit of matching) {
        const range = currentPeriod(limit.period, date, weekStart);
        const already = saved !== undefined && saved.date >= range.from && saved.date <= range.to ? sum(counted(limit, saved.parts)) : 0;
        const spent = Math.max(0, (await repository.spent(targetOf(limit), range.from, range.to)) - already);
        meters.push({ ...meterPreview(limit.amountMinor, spent, sum(counted(limit, parts))), limit, range });
      }
      return meters;
    },

    async homeCard(weekStart) {
      const day = today();
      const at = now();
      return deps.db.transaction(async (tx) => {
        const repository = createLimitRepository(tx);
        const limits = await repository.listLive();
        let best: LimitCard | null = null;
        for (const limit of limits) {
          const status = await statusOf(tx, limit, weekStart, day);
          const reached = reachedLevels(limit, status.spentMinor, status.range, day);
          const fired = await repository.firedIn(limit.id, status.range.from);
          // Spend dropped back below a level (an entry deleted or moved): it may fire again (D-114).
          for (const alert of fired) {
            if (!reached.includes(alert.level)) await repository.clearFired(limit.id, status.range.from, alert.level);
          }
          const stillFired = fired.filter((alert) => reached.includes(alert.level));
          const level = levelToFire(reached, new Set(stillFired.map((alert) => alert.level)));
          if (level !== null) await repository.recordFired({ id: deps.newId(), budgetId: limit.id, periodFrom: status.range.from, level }, at);
          const showing = await repository.firedIn(limit.id, status.range.from);
          if (showing.some((alert) => alert.putAwayAt !== null)) continue;
          const strongest = showing.reduce<AlertLevel | null>((top, alert) => (top === null || LEVEL_RANK[alert.level] > LEVEL_RANK[top] ? alert.level : top), null);
          if (strongest === null) continue;
          const card: LimitCard = {
            limit,
            level: strongest,
            range: status.range,
            spentMinor: status.spentMinor,
            percent: status.percent,
            pastByMinor: Math.max(0, status.spentMinor - limit.amountMinor),
            projectedMinor: status.projectedMinor,
          };
          if (best === null || LEVEL_RANK[card.level] > LEVEL_RANK[best.level] || (card.level === best.level && card.percent > best.percent)) best = card;
        }
        return best;
      });
    },

    async putAway(limitId, periodFrom) {
      const at = now();
      await deps.db.transaction((tx) => createLimitRepository(tx).putAway(limitId, periodFrom, at));
    },
  };
}
