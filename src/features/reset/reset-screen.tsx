import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';
import { Button, Card, Dialog, HelperText, Icon, Portal, Text, TextInput, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { KeyboardScrollView } from '@/components/keyboard-scroll-view';
import type { LedgerSummary } from '@/db/backup';
import { isResetConfirmed, RESET_WORD } from '@/domain/settings/reset-confirmation';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ResetError, type ResetErrorCode } from '@/services/reset-service';
import { useResetService } from '@/services/use-services';
import { useToastStore } from '@/stores/toast-store';

const DELETED: readonly { readonly icon: string; readonly text: TranslationKey }[] = [
  { icon: 'receipt-text-outline', text: 'reset.deleted.entries' },
  { icon: 'calendar-sync-outline', text: 'reset.deleted.plans' },
  { icon: 'shape-outline', text: 'reset.deleted.categories' },
  { icon: 'cog-outline', text: 'reset.deleted.settings' },
];

const ERROR_KEYS: Readonly<Record<ResetErrorCode, TranslationKey>> = {
  SCAN_OPEN: 'reset.error.scanOpen',
  IMPORT_RUNNING: 'reset.error.importRunning',
  FAILED: 'reset.error.failed',
};

/**
 * Settings › Reset all data (D-244). Says what goes and what stays, offers a backup, then asks twice:
 * the user types a word, and a last dialog names how many entries are lost. There is no undo.
 */
export function ResetScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const service = useResetService();
  /** Null until counted, or when counting failed: a damaged ledger must still be possible to reset. */
  const [ledger, setLedger] = useState<LedgerSummary | null>(null);
  const [typed, setTyped] = useState('');
  const [asking, setAsking] = useState(false);
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const busy = status === 'busy';

  useEffect(() => {
    service.currentLedger().then(setLedger, () => setLedger(null));
  }, [service]);

  // Nobody should type a new entry while everything is being deleted.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => busy);
      return () => subscription.remove();
    }, [busy]),
  );

  const run = () => {
    setAsking(false);
    setStatus('busy');
    setProblem(null);
    service.resetAll().then(
      ({ filesLeft }) => {
        useToastStore.getState().show({ message: t(filesLeft ? 'reset.done.filesLeft' : 'reset.done'), tone: filesLeft ? 'error' : 'neutral', testID: 'reset-done' });
        router.dismissTo('/');
      },
      (error: unknown) => {
        setStatus('failed');
        setProblem(error instanceof ResetError ? ERROR_KEYS[error.code] : 'reset.error.failed');
      },
    );
  };

  const n = (value: number) => formatCount(value, language);

  return (
    <>
      <Stack.Screen options={{ headerBackVisible: !busy, gestureEnabled: !busy }} />
      <KeyboardScrollView
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
        testID="reset-screen">
        <View style={[styles.warning, { backgroundColor: theme.colors.errorContainer }]} testID="reset-warning">
          <Icon source="alert-octagon-outline" size={28} color={theme.colors.onErrorContainer} />
          <View style={styles.warningText}>
            <Text variant="titleMedium" accessibilityRole="header" style={{ color: theme.colors.onErrorContainer }}>
              {t('reset.warning.title')}
            </Text>
            <Text variant="bodyMedium" style={{ color: theme.colors.onErrorContainer }}>
              {t('reset.warning.body')}
            </Text>
          </View>
        </View>

        <Card mode="outlined">
          <Card.Content style={styles.card}>
            <Text variant="titleSmall" accessibilityRole="header">
              {t('reset.deleted.title')}
            </Text>
            {DELETED.map(({ icon, text }) => (
              <View key={text} style={styles.row}>
                <Icon source={icon} size={20} color={theme.colors.error} />
                <Text variant="bodyMedium" style={styles.flex}>
                  {t(text)}
                </Text>
              </View>
            ))}
            {ledger === null ? null : (
              <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]} testID="reset-counts">
                {t('reset.counts', { entries: n(ledger.transactionCount), receipts: n(ledger.receiptCount) })}
              </Text>
            )}
          </Card.Content>
        </Card>

        <View style={styles.row}>
          <Icon source="shield-check-outline" size={20} color={theme.colors.onSurfaceVariant} />
          <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
            {t('reset.kept')}
          </Text>
        </View>

        <Button mode="outlined" icon="cloud-lock-outline" disabled={busy} testID="reset-backup" onPress={() => router.push('/settings/backup')}>
          {t('reset.backup')}
        </Button>

        <View style={styles.confirm}>
          <Text variant="bodyMedium">{t('reset.type', { word: RESET_WORD })}</Text>
          <TextInput
            mode="outlined"
            value={typed}
            placeholder={RESET_WORD}
            accessibilityLabel={t('reset.type', { word: RESET_WORD })}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            disabled={busy}
            testID="reset-word"
            onChangeText={setTyped}
          />
          <ActionButton
            kind="confirm"
            mode="contained"
            danger
            icon="delete-forever-outline"
            label={t('reset.action')}
            busyLabel={t('reset.working')}
            status={status}
            reason={problem === null ? undefined : t(problem)}
            disabled={!isResetConfirmed(typed)}
            testID="reset-start"
            onPress={() => {
              Keyboard.dismiss();
              setAsking(true);
            }}
          />
          {problem === null ? null : (
            <HelperText type="error" testID="reset-error">
              {t(problem)}
            </HelperText>
          )}
        </View>
      </KeyboardScrollView>

      <Portal>
        <Dialog visible={asking} onDismiss={() => setAsking(false)} testID="reset-dialog">
          <Dialog.Icon icon="alert-octagon-outline" color={theme.colors.error} />
          <Dialog.Title style={styles.center}>{t('reset.confirm.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {ledger === null || ledger.transactionCount === 0
                ? t('reset.confirm.body.none')
                : t(ledger.transactionCount === 1 ? 'reset.confirm.body.one' : 'reset.confirm.body', { n: n(ledger.transactionCount) })}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button testID="reset-dialog-cancel" onPress={() => setAsking(false)}>
              {t('common.cancel')}
            </Button>
            <Button textColor={theme.colors.error} testID="reset-dialog-yes" onPress={run}>
              {t('reset.action')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  warning: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: 16 },
  warningText: { flex: 1, gap: 4 },
  card: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  confirm: { gap: 12, marginTop: 8 },
  center: { textAlign: 'center' },
});
