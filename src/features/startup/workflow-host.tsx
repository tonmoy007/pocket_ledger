import { useEffect, useRef } from 'react';

import { createReceiptJournal } from '@/ai/workflows/receipt-journal';
import { runStartupQueue } from '@/ai/workflows/startup-queue';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { toLocalDate } from '@/domain/date/local-date';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { useCurrencyService, useHelperStats, useInsightService, useRecurringService, useWorkflowRunner } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useStartupStore } from '@/stores/startup-store';

/**
 * Runs the start-up queue once per launch, after the first screen is drawn (D-133), and keeps the
 * receipt scan's run journal (D-134). Renders nothing; with every workflow off it only sweeps.
 */
export function WorkflowHost() {
  const runner = useWorkflowRunner();
  const recurring = useRecurringService();
  const insights = useInsightService();
  const stats = useHelperStats();
  const currency = useCurrencyService();
  const started = useRef(false);

  useEffect(() => {
    const journal = createReceiptJournal(runner);
    return useReceiptScanStore.subscribe((next, previous) => {
      void journal(previous, next);
    });
  }, [runner]);

  useEffect(() => {
    if (started.current) return;
    // After the first frame, so Home is never held up by the queue.
    const task = setTimeout(() => {
      started.current = true;
      const settings = useSettingsStore.getState();
      void runStartupQueue({
        runner,
        today: toLocalDate(new Date()),
        now: () => Date.now(),
        findDueBills: async () => (await recurring.overview(settings.nextIncomeDate)).due.map((bill) => bill.occurrenceId),
        refreshIdeas: async () => {
          await insights.load(resolveWeekStart(settings.weekStart, getDeviceFirstWeekday()));
        },
        pruneStats: () => stats.prune(),
      }).then(async (report) => {
        useStartupStore.getState().setSummary({ ms: report.ms, overBudget: report.overBudget, interrupted: report.interrupted, ran: report.ran, deferred: report.deferred });
        await report.later();
        // Seven days after a change of currency the copy behind "Go back" is removed (D-208).
        await currency.sweep().catch(() => undefined);
      });
    }, 0);
    return () => clearTimeout(task);
  }, [runner, recurring, insights, stats, currency]);

  return null;
}
