import type { SqlExecutor } from '@/db/sql-executor';
import type { Weekday } from '@/domain/dashboard/dashboard';
import { createDashboardService } from '@/services/dashboard-service';
import type { DerivedCache } from '@/services/derived-cache';
import { createReportService } from '@/services/report-service';
import { systemClock, type Clock } from '@/utils/clock';

/** Every call computes: timings measure the queries, not the cache. */
const NO_CACHE: DerivedCache = { get: (_key, compute) => compute() };

export interface Timing {
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

export function summarizeTimings(samples: readonly number[]): Timing {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (fraction: number) => sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)] ?? 0;
  return { medianMs: at(0.5), p95Ms: at(0.95), maxMs: sorted[sorted.length - 1] ?? 0 };
}

/**
 * Development builds only: how long Home and the month report take to compute on this ledger, with
 * the cache bypassed (the SRS §3 budget, D-53). Reports times only, never figures.
 */
export async function timeHomeAndReports(
  db: SqlExecutor,
  weekStart: Weekday,
  runs = 10,
  clock: Clock = systemClock,
  now: () => number = () => performance.now(),
): Promise<{ home: Timing; report: Timing }> {
  const dashboard = createDashboardService(db, clock, NO_CACHE);
  const reports = createReportService(db, clock, NO_CACHE);
  const home: number[] = [];
  const report: number[] = [];
  for (let run = 0; run < runs; run++) {
    let start = now();
    await dashboard.load({ period: 'month', openingBalance: null, weekStart });
    home.push(now() - start);
    start = now();
    await reports.load({ period: 'month', anchor: null, weekStart });
    report.push(now() - start);
  }
  return { home: summarizeTimings(home), report: summarizeTimings(report) };
}
