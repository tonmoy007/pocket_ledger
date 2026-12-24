import { useEffect, useMemo } from 'react';
import { AppState } from 'react-native';

import { useDatabase } from '@/db/database-provider';
import { widgetBridge } from '@/services/widget-bridge';
import { createWidgetService } from '@/services/widget-service';
import { useCaptureStore } from '@/stores/capture-store';
import { useSettingsStore } from '@/stores/settings-store';

/**
 * Keeps the home screen widgets up to date (D-198): at start, after a quick add, when a setting they
 * use changes, and when the app leaves the screen, which covers every other way to change the
 * ledger. Renders nothing, and does nothing where there are no widgets.
 */
export function WidgetHost() {
  const { executor } = useDatabase();
  const language = useSettingsStore((state) => state.language);
  const symbol = useSettingsStore((state) => state.currency.symbol);
  const code = useSettingsStore((state) => state.currency.code);
  const quickAddItems = useSettingsStore((state) => state.quickAddItems);
  const widgetAmounts = useSettingsStore((state) => state.widgetAmounts);
  const ledgerVersion = useCaptureStore((state) => state.ledgerVersion);
  const service = useMemo(
    () => (widgetBridge === null ? null : createWidgetService({ db: executor, bridge: widgetBridge, settings: () => useSettingsStore.getState() })),
    [executor],
  );

  useEffect(() => {
    // After the first frame, so Home is never held up.
    const task = setTimeout(() => void service?.refresh(), 0);
    return () => clearTimeout(task);
  }, [service, language, symbol, code, quickAddItems, widgetAmounts, ledgerVersion]);

  useEffect(() => {
    if (service === null) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') void service.refresh();
    });
    return () => subscription.remove();
  }, [service]);

  return null;
}
