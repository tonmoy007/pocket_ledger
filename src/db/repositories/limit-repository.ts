import type { AlertLevel, Limit, LimitPeriod, LimitScope } from '@/domain/limits/limits';

import type { SqlExecutor } from '../sql-executor';

/** Limits (`budgets`) and which alert levels fired (`budget_alerts`), migration 010. */

interface BudgetRow {
  id: string;
  scope: LimitScope;
  category_id: string | null;
  group_id: string | null;
  period: LimitPeriod;
  amount_minor: number;
  alert_half: number;
  alert_close: number;
  alert_reached: number;
  alert_pace: number;
  updated_at: string;
}

const COLUMNS = 'id, scope, category_id, group_id, period, amount_minor, alert_half, alert_close, alert_reached, alert_pace, updated_at';

function toLimit(row: BudgetRow): Limit {
  return {
    id: row.id,
    scope: row.scope,
    targetId: (row.scope === 'category' ? row.category_id : row.group_id) ?? '',
    period: row.period,
    amountMinor: row.amount_minor,
    alerts: { half: row.alert_half === 1, close: row.alert_close === 1, reached: row.alert_reached === 1, pace: row.alert_pace === 1 },
    updatedAt: row.updated_at,
  };
}

export interface LimitTarget {
  readonly scope: LimitScope;
  readonly targetId: string;
}

export interface FiredAlert {
  readonly budgetId: string;
  readonly level: AlertLevel;
  readonly firedAt: string;
  readonly putAwayAt: string | null;
}

export interface LimitRepository {
  listLive(): Promise<Limit[]>;
  findLive(id: string): Promise<Limit | null>;
  /** A live limit on this target and period, if there is one. */
  findLiveFor(scope: LimitScope, targetId: string, period: LimitPeriod): Promise<Limit | null>;
  /** The stored row whether live or removed. */
  findAny(id: string): Promise<(Limit & { readonly deletedAt: string | null }) | null>;
  insert(limit: Omit<Limit, 'updatedAt'>, now: string): Promise<void>;
  update(limit: Omit<Limit, 'updatedAt'>, now: string): Promise<void>;
  setDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
  /**
   * Live expense entries counted by a limit, dated `from`..`to`: the category's (plus Untracked
   * for a limit on Other, D-117), or every category in the group.
   */
  spent(target: LimitTarget, from: string, to: string): Promise<number>;
  /** The first date of any live expense, for "not enough data yet". */
  firstExpenseDate(): Promise<string | null>;
  firedIn(budgetId: string, periodFrom: string): Promise<FiredAlert[]>;
  /** Records a level as fired once for this period; a second call changes nothing. */
  recordFired(alert: { readonly id: string; readonly budgetId: string; readonly periodFrom: string; readonly level: AlertLevel }, now: string): Promise<boolean>;
  putAway(budgetId: string, periodFrom: string, now: string): Promise<void>;
  /** Re-arms a level once spend dropped back below it (an entry deleted or moved, D-114). */
  clearFired(budgetId: string, periodFrom: string, level: AlertLevel): Promise<void>;
}

const OTHER_CATEGORY_ID = 'cat_other';
const UNTRACKED_CATEGORY_ID = 'cat_untracked';

export function createLimitRepository(db: SqlExecutor): LimitRepository {
  return {
    async listLive() {
      const rows = await db.getAll<BudgetRow>(`SELECT ${COLUMNS} FROM budgets WHERE deleted_at IS NULL ORDER BY created_at, rowid`);
      return rows.map(toLimit);
    },

    async findLive(id) {
      const row = await db.getFirst<BudgetRow>(`SELECT ${COLUMNS} FROM budgets WHERE id = ? AND deleted_at IS NULL`, [id]);
      return row === null ? null : toLimit(row);
    },

    async findLiveFor(scope, targetId, period) {
      const row = await db.getFirst<BudgetRow>(
        `SELECT ${COLUMNS} FROM budgets
          WHERE deleted_at IS NULL AND scope = ? AND period = ? AND COALESCE(category_id, group_id) = ?`,
        [scope, period, targetId],
      );
      return row === null ? null : toLimit(row);
    },

    async findAny(id) {
      const row = await db.getFirst<BudgetRow & { deleted_at: string | null }>(`SELECT ${COLUMNS}, deleted_at FROM budgets WHERE id = ?`, [id]);
      return row === null ? null : { ...toLimit(row), deletedAt: row.deleted_at };
    },

    async insert(limit, now) {
      await db.run(
        `INSERT INTO budgets (id, scope, category_id, group_id, period, amount_minor, alert_half, alert_close, alert_reached, alert_pace, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          limit.id,
          limit.scope,
          limit.scope === 'category' ? limit.targetId : null,
          limit.scope === 'group' ? limit.targetId : null,
          limit.period,
          limit.amountMinor,
          limit.alerts.half ? 1 : 0,
          limit.alerts.close ? 1 : 0,
          limit.alerts.reached ? 1 : 0,
          limit.alerts.pace ? 1 : 0,
          now,
          now,
        ],
      );
    },

    async update(limit, now) {
      await db.run(
        `UPDATE budgets SET amount_minor = ?, period = ?, alert_half = ?, alert_close = ?, alert_reached = ?, alert_pace = ?, updated_at = ?
          WHERE id = ?`,
        [
          limit.amountMinor,
          limit.period,
          limit.alerts.half ? 1 : 0,
          limit.alerts.close ? 1 : 0,
          limit.alerts.reached ? 1 : 0,
          limit.alerts.pace ? 1 : 0,
          now,
          limit.id,
        ],
      );
    },

    async setDeleted(id, deletedAt, now) {
      await db.run('UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async spent(target, from, to) {
      if (target.scope === 'group') {
        const row = await db.getFirst<{ total: number | null }>(
          `SELECT SUM(t.amount_minor) AS total FROM category_spending t
             JOIN categories c ON c.id = t.category_id
            WHERE t.deleted_at IS NULL AND t.type = 'expense' AND c.group_id = ?
              AND t.transaction_date >= ? AND t.transaction_date <= ?`,
          [target.targetId, from, to],
        );
        return row?.total ?? 0;
      }
      const ids = target.targetId === OTHER_CATEGORY_ID ? [OTHER_CATEGORY_ID, UNTRACKED_CATEGORY_ID] : [target.targetId, target.targetId];
      const row = await db.getFirst<{ total: number | null }>(
        `SELECT SUM(amount_minor) AS total FROM category_spending
          WHERE deleted_at IS NULL AND type = 'expense' AND category_id IN (?, ?)
            AND transaction_date >= ? AND transaction_date <= ?`,
        [ids[0] as string, ids[1] as string, from, to],
      );
      return row?.total ?? 0;
    },

    async firstExpenseDate() {
      const row = await db.getFirst<{ first: string | null }>(
        "SELECT MIN(transaction_date) AS first FROM transactions WHERE deleted_at IS NULL AND type = 'expense'",
      );
      return row?.first ?? null;
    },

    async firedIn(budgetId, periodFrom) {
      const rows = await db.getAll<{ budget_id: string; level: AlertLevel; fired_at: string; put_away_at: string | null }>(
        'SELECT budget_id, level, fired_at, put_away_at FROM budget_alerts WHERE budget_id = ? AND period_from = ?',
        [budgetId, periodFrom],
      );
      return rows.map((row) => ({ budgetId: row.budget_id, level: row.level, firedAt: row.fired_at, putAwayAt: row.put_away_at }));
    },

    async recordFired(alert, now) {
      const result = await db.run(
        `INSERT INTO budget_alerts (id, budget_id, period_from, level, fired_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (budget_id, period_from, level) DO NOTHING`,
        [alert.id, alert.budgetId, alert.periodFrom, alert.level, now],
      );
      return result.changes > 0;
    },

    async putAway(budgetId, periodFrom, now) {
      await db.run('UPDATE budget_alerts SET put_away_at = ? WHERE budget_id = ? AND period_from = ? AND put_away_at IS NULL', [
        now,
        budgetId,
        periodFrom,
      ]);
    },

    async clearFired(budgetId, periodFrom, level) {
      await db.run('DELETE FROM budget_alerts WHERE budget_id = ? AND period_from = ? AND level = ?', [budgetId, periodFrom, level]);
    },
  };
}
