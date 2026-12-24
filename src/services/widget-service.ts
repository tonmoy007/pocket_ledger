import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { currentPeriod } from '@/domain/dashboard/dashboard';
import { addDays, toLocalDate } from '@/domain/date/local-date';
import { offerableQuickAddItems } from '@/domain/quick-add/quick-add';
import type { AppSettings } from '@/domain/settings/settings';
import { ALL_TRANSACTIONS, type DateRange, type TransactionSummary } from '@/domain/transaction/transaction-query';
import { translate } from '@/localization/i18n';
import { systemClock, type Clock } from '@/utils/clock';

import type { WidgetBridge } from './widget-bridge';
import { buildWidgetSnapshot, WIDGET_DAYS, type WidgetDayFigures, type WidgetSnapshot } from './widget-snapshot';

export type WidgetSettings = Pick<AppSettings, 'language' | 'currency' | 'quickAddItems' | 'widgetAmounts'>;

export interface WidgetService {
  /**
   * Works out the widgets' text and hands it over when it changed. Calls run one after another and
   * each reads the settings when it starts, so the last one always wins. If anything fails, the
   * stored text is deleted: a widget may ask for the app, but never shows a stale figure.
   */
  refresh(): Promise<void>;
}

export async function computeWidgetSnapshot(db: SqlExecutor, settings: WidgetSettings, clock: Clock): Promise<WidgetSnapshot> {
  const transactions = createTransactionRepository(db);
  const today = toLocalDate(clock());
  const summarize = (range: DateRange) => transactions.summarize({ ...ALL_TRANSACTIONS, from: range.from, to: range.to });
  // Seven days touch at most two months.
  const months = new Map<string, Promise<TransactionSummary>>();
  const days = await Promise.all(
    Array.from({ length: WIDGET_DAYS }, async (_, index): Promise<WidgetDayFigures> => {
      const date = addDays(today, index);
      const range = currentPeriod('month', date, 0);
      const month = months.get(range.from) ?? summarize(range);
      months.set(range.from, month);
      const [day, totals] = await Promise.all([summarize({ from: date, to: date }), month]);
      return { date, spentMinor: day.expenseMinor, count: day.count, monthExpenseMinor: totals.expenseMinor, monthIncomeMinor: totals.incomeMinor };
    }),
  );
  const categories = settings.quickAddItems.length === 0 ? [] : await createCategoryRepository(db).listActive();
  return buildWidgetSnapshot({
    days,
    offers: offerableQuickAddItems(settings.quickAddItems, categories),
    showAmounts: settings.widgetAmounts,
    moneyFormat: { language: settings.language, symbol: settings.currency.symbol, currency: settings.currency.code },
    t: (key, params) => translate(settings.language, key, params),
  });
}

export function createWidgetService({
  db,
  bridge,
  settings,
  clock = systemClock,
}: {
  readonly db: SqlExecutor;
  readonly bridge: Pick<WidgetBridge, 'setSnapshot' | 'clear'>;
  readonly settings: () => WidgetSettings;
  readonly clock?: Clock;
}): WidgetService {
  let sent: string | null = null;
  let queue: Promise<void> = Promise.resolve();

  const run = async () => {
    try {
      const json = JSON.stringify(await computeWidgetSnapshot(db, settings(), clock));
      if (json === sent) return;
      await bridge.setSnapshot(json);
      sent = json;
    } catch {
      sent = null;
      await bridge.clear().catch(() => undefined);
    }
  };

  return {
    refresh() {
      queue = queue.then(run);
      return queue;
    },
  };
}
