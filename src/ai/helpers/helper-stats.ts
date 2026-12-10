import { createHelperStatsRepository } from '@/db/repositories/helper-stats-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { addDays, toLocalDate } from '@/domain/date/local-date';
import { systemClock, type Clock } from '@/utils/clock';

import type { HelperId } from './manifests';
import type { HelperStatsRecorder } from './run-helper';

/** D-136: stats cover 30 days. */
export const HELPER_STATS_DAYS = 30;

export interface HelperStatsService extends HelperStatsRecorder {
  /** The user kept what a helper suggested (for example saved the suggested category). */
  kept(helperId: HelperId): Promise<void>;
  summary(): Promise<Map<string, { readonly runs: number; readonly kept: number; readonly fellBack: number; readonly averageMs: number }>>;
  prune(): Promise<void>;
}

export function createHelperStats(db: SqlExecutor, clock: Clock = systemClock): HelperStatsService {
  const repository = createHelperStatsRepository(db);
  const today = () => toLocalDate(clock());
  return {
    async record(helperId, event) {
      await repository.add(helperId, today(), { runs: event.ran ? 1 : 0, kept: 0, fellBack: event.fellBack ? 1 : 0, ms: event.ms });
    },
    async kept(helperId) {
      await repository.add(helperId, today(), { runs: 0, kept: 1, fellBack: 0, ms: 0 });
    },
    async summary() {
      const rows = await repository.since(addDays(today(), -(HELPER_STATS_DAYS - 1)));
      return new Map(
        rows.map((row) => [row.helperId, { runs: row.runs, kept: row.kept, fellBack: row.fellBack, averageMs: row.runs > 0 ? Math.round(row.totalMs / row.runs) : 0 }]),
      );
    },
    async prune() {
      await repository.prune(addDays(today(), -HELPER_STATS_DAYS));
    },
  };
}
