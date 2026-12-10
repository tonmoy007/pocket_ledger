import { useEffect, type ReactNode } from 'react';
import { Button } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import { isDatabaseInitError } from '@/db/errors';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

export function DatabaseLoadingView() {
  const { t } = useTranslation();
  return <StateView loading title={t('db.loading')} />;
}

export function DatabaseErrorView({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const messageKey: TranslationKey = isDatabaseInitError(error) ? `db.error.${error.code}` : 'db.error.unknown';
  return (
    <StateView
      tone="error"
      icon="database-alert"
      title={t('db.error.title')}
      body={t(messageKey)}
      action={
        <Button mode="contained" onPress={onRetry}>
          {t('db.error.retry')}
        </Button>
      }
    />
  );
}

/** Loads persisted settings before rendering the app to avoid a language/theme flash. */
export function SettingsHydrator({ children }: { children: ReactNode }) {
  const settingsService = useSettingsService();
  const hydrated = useSettingsStore((state) => state.hydrated);

  useEffect(() => {
    settingsService.load().catch(() => {
      // Settings are non-financial; fall back to defaults rather than blocking the ledger.
      const { language, themeMode, deleteReceiptImagesAfterSave, openingBalance, weekStart, nextIncomeDate, hydrate } =
        useSettingsStore.getState();
      hydrate({ language, themeMode, deleteReceiptImagesAfterSave, openingBalance, weekStart, nextIncomeDate });
    });
  }, [settingsService]);

  if (!hydrated) return <DatabaseLoadingView />;
  return <>{children}</>;
}
