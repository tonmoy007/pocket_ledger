import type { LocalDate } from '@/domain/date/local-date';

import type { SqlExecutor } from '../sql-executor';

/** Counts per helper and day (D-136, migration 011). Never inputs, outputs, names or amounts. */
export interface HelperStatsRow {
  readonly helperId: string;
  readonly runs: number;
  readonly kept: number;
  readonly fellBack: number;
  readonly totalMs: number;
}

export interface HelperStatsRepository {
  add(helperId: string, day: LocalDate, counts: { readonly runs: number; readonly kept: number; readonly fellBack: number; readonly ms: number }): Promise<void>;
  /** Sums per helper from `fromDay` on. */
  since(fromDay: LocalDate): Promise<HelperStatsRow[]>;
  /** Drops days before `beforeDay` (kept 30 days). */
  prune(beforeDay: LocalDate): Promise<void>;
}

export function createHelperStatsRepository(db: SqlExecutor): HelperStatsRepository {
  return {
    async add(helperId, day, counts) {
      await db.run(
        `INSERT INTO helper_stats (helper_id, day, runs, kept, fell_back, total_ms) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(helper_id, day) DO UPDATE SET
             runs = runs + excluded.runs, kept = kept + excluded.kept,
             fell_back = fell_back + excluded.fell_back, total_ms = total_ms + excluded.total_ms`,
        [helperId, day, counts.runs, counts.kept, counts.fellBack, Math.max(0, Math.round(counts.ms))],
      );
    },
    async since(fromDay) {
      const rows = await db.getAll<{ helper_id: string; runs: number; kept: number; fell_back: number; total_ms: number }>(
        `SELECT helper_id, SUM(runs) AS runs, SUM(kept) AS kept, SUM(fell_back) AS fell_back, SUM(total_ms) AS total_ms
           FROM helper_stats WHERE day >= ? GROUP BY helper_id ORDER BY helper_id`,
        [fromDay],
      );
      return rows.map((row) => ({ helperId: row.helper_id, runs: row.runs, kept: row.kept, fellBack: row.fell_back, totalMs: row.total_ms }));
    },
    async prune(beforeDay) {
      await db.run('DELETE FROM helper_stats WHERE day < ?', [beforeDay]);
    },
  };
}
