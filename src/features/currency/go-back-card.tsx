import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Dialog, HelperText, Icon, Portal, Text, useTheme } from 'react-native-paper';

import { ActionButton } from '@/components/action-button';
import { toLocalDate } from '@/domain/date/local-date';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useCurrencyService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { useToastStore } from '@/stores/toast-store';

import { currencyErrorKey, currencyNameKey } from './currency-labels';

/** "Go back to taka" for the seven days after a change of currency (D-208). Nothing when there is no copy. */
export function GoBackCard() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useCurrencyService();
  const copy = useSettingsStore((state) => state.currencySafetyCopy);
  /** Entries that would be lost; null while the question is not open. */
  const [touched, setTouched] = useState<number | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [problem, setProblem] = useState<TranslationKey | null>(null);

  if (copy === null) return null;
  const currency = t(currencyNameKey(copy.from.code));
  const date = (instant: string) => formatDate(toLocalDate(new Date(instant)), language);

  const ask = () => {
    setProblem(null);
    setState('idle');
    service.touchedSinceChange().then(setTouched, () => setProblem('currency.error.failed'));
  };
  const goBack = () => {
    setTouched(null);
    setState('busy');
    service.goBack().then(
      () => {
        useToastStore.getState().show({ message: t('currency.back.done', { currency }), tone: 'neutral', testID: 'currency-went-back' });
        router.dismissTo('/');
      },
      (error: unknown) => {
        setState('failed');
        setProblem(currencyErrorKey(error));
      },
    );
  };

  return (
    <>
      <Card mode="outlined" testID="currency-go-back-card">
        <Card.Content style={styles.card}>
          <View style={styles.row}>
            <Icon source="history" size={22} color={theme.colors.primary} />
            <Text variant="titleSmall" style={styles.flex}>
              {t('currency.back.title', { currency, date: date(copy.at) })}
            </Text>
          </View>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('currency.back.until', { date: date(copy.expiresAt) })}
          </Text>
          <ActionButton
            kind="confirm"
            mode="outlined"
            icon="undo-variant"
            label={t('currency.back.action', { currency })}
            busyLabel={t('currency.back.working')}
            status={state}
            testID="currency-go-back"
            onPress={ask}
          />
          {problem !== null ? (
            <HelperText type="error" testID="currency-go-back-error">
              {t(problem)}
            </HelperText>
          ) : null}
        </Card.Content>
      </Card>
      <Portal>
        <Dialog visible={touched !== null} onDismiss={() => setTouched(null)} testID="currency-go-back-dialog">
          <Dialog.Title>{t('currency.back.action', { currency })}</Dialog.Title>
          <Dialog.Content style={styles.card}>
            <Text variant="bodyMedium">{t('currency.back.confirm', { date: date(copy.at) })}</Text>
            {touched !== null && touched > 0 ? (
              <Text variant="bodyMedium" style={{ color: theme.colors.error }} testID="currency-go-back-lost">
                {t(touched === 1 ? 'currency.back.lost.one' : 'currency.back.lost', { n: formatCount(touched, language) })}
              </Text>
            ) : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setTouched(null)}>{t('common.cancel')}</Button>
            <Button testID="currency-go-back-yes" onPress={goBack}>
              {t('currency.back.yes')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
});
