import { createWidget } from 'expo-widgets';

import { en } from '@/localization/en';
import { WIDGET_PALETTES } from '@/theme/widget-colors';

import { QuickAddWidget } from './ios-widgets/quick-add-widget';
import { openTodayProps, quickAddProps, todayTimeline } from './ios-widgets/timeline';
import { TodayWidget } from './ios-widgets/today-widget';
import type { WidgetBridge } from './widget-bridge';
import type { WidgetSnapshot } from './widget-snapshot';

export type { WidgetBridge, WidgetKind } from './widget-bridge';

/** What the widgets say until the app has prepared text in the user's language. */
const LABELS: WidgetSnapshot['labels'] = {
  spentToday: en['widget.spentToday'],
  expense: en['widget.expense'],
  scan: en['widget.scan'],
  income: en['widget.income'],
  addExpense: en['widget.addExpense'],
  scanReceipt: en['widget.scanReceipt'],
  addIncome: en['widget.addIncome'],
  openTitle: en['widget.open.title'],
  openBody: en['widget.open.body'],
};
const FIRST_TODAY = openTodayProps(LABELS, WIDGET_PALETTES);
const FIRST_QUICK_ADD = quickAddProps({ labels: LABELS, items: [] }, WIDGET_PALETTES);

/**
 * The iPhone side of the home screen widgets (D-267): `expo-widgets` keeps the prepared text in the
 * storage the app shares with its widgets, and iOS moves to the next day by itself.
 */
function createBridge(): WidgetBridge {
  // The names are the ones in `app.json`; the iPhone finds a placed widget by its name.
  const today = createWidget('TodayWidget', TodayWidget, FIRST_TODAY);
  const quickAdd = createWidget('QuickAddWidget', QuickAddWidget, FIRST_QUICK_ADD);
  return {
    async setSnapshot(json) {
      const snapshot = JSON.parse(json) as WidgetSnapshot;
      today.updateTimeline(todayTimeline(snapshot, WIDGET_PALETTES));
      quickAdd.updateSnapshot(quickAddProps(snapshot, WIDGET_PALETTES));
    },
    async clear() {
      today.updateSnapshot(FIRST_TODAY);
      quickAdd.updateSnapshot(FIRST_QUICK_ADD);
    },
    // An iPhone app cannot place its own widget; Settings › Widgets says how to do it by hand.
    async canPin() {
      return false;
    },
    async pin() {
      return false;
    },
  };
}

/** This runs while the app starts, so a widget that cannot be set up must not stop the ledger from opening. */
function bridgeOrNull(): WidgetBridge | null {
  try {
    return createBridge();
  } catch {
    return null;
  }
}

export const widgetBridge: WidgetBridge | null = bridgeOrNull();
