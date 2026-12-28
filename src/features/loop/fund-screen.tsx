import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Checkbox, HelperText, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { StateView } from '@/components/state-view';
import { toLocalDate } from '@/domain/date/local-date';
import { weeklyAmount } from '@/domain/habit/occasions';
import { formatAmount, parseAmountToMinor } from '@/domain/money/money';
import { amountInputText } from '@/domain/transaction/manual-entry';
import { AnimatedBar, FadeSwap } from '@/features/dashboard/motion';
import { categoryName } from '@/features/insights/insight-copy';
import { useNameBook } from '@/features/insights/use-name-book';
import { formatDate } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useLoopService } from '@/services/use-services';
import { systemClock } from '@/utils/clock';

import { count, occasionName } from './loop-text';
import { useLoaded } from './use-loaded';

/**
 * Eid Tohobil's one-tap fund (SRS §23.5.4): last year's spending around the occasion, shown with its
 * entries so the user can remove any, and the weekly amount that covers it. With under a year of
 * history the user types a target. The pot is a label: no money moves.
 */
export function FundScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const occasionId = typeof id === 'string' ? id : '';
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const loop = useLoopService();
  const load = useCallback(() => loop.fundStart(occasionId), [loop, occasionId]);
  const { state, reload } = useLoaded(load);
  const names = useNameBook(state.status);
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (minor: number) => formatAmount(minor, moneyFormat);
  const today = useMemo(() => toLocalDate(systemClock()), []);

  const start = state.status === 'ready' ? state.value : null;
  // Until the user ticks or unticks, the preselected entries stand.
  const chosen: ReadonlySet<string> = selected ?? new Set(start?.cost?.preselected ?? []);

  if (state.status === 'loading') return <StateView loading title={t('occasion.fund.title')} />;
  if (state.status === 'error' || start === null) {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('occasion.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const name = occasionName(start.occasion.bundledKey, start.occasion.name, t);
  const picked = start.cost === null ? [] : start.cost.entries.filter((entry) => chosen.has(entry.id));
  const fromEntries = picked.reduce((sum, entry) => sum + entry.amountMinor, 0);
  const targetMinor = typed !== null ? parseAmountToMinor(typed) : start.cost === null ? null : fromEntries;
  const targetOk = targetMinor !== null && targetMinor > 0;
  const weekly = targetOk ? weeklyAmount(targetMinor, today, start.next, moneyFormat.currency) : null;

  const save = () => {
    if (!targetOk) return;
    setSaving(true);
    loop
      .createFund({ occasionId: start.occasion.id, potId: randomUUID(), targetMinor, date: start.next }, name)
      .then(
        () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          router.back();
        },
        () => setError(t('occasion.error.save')),
      )
      .finally(() => setSaving(false));
  };

  return (
    <KeyboardScreen footerInset={insets.bottom} style={[styles.fill, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="fund-screen">
        <Text variant="headlineSmall">{t(start.weeks === 1 ? 'occasion.fund.heading.one' : 'occasion.fund.heading', { name, weeks: count(start.weeks, language) })}</Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('occasion.fund.date', { date: formatDate(start.next, language) })}
        </Text>

        {start.cost !== null ? (
          <View style={styles.section}>
            <Text variant="titleMedium">{t('occasion.fund.lastYear', { date: formatDate(start.last ?? start.next, language) })}</Text>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('occasion.fund.lastYearHow', { usual: money(start.cost.baselinePerDayMinor) })}
            </Text>
            <Card mode="contained">
              {start.cost.entries.slice(0, 30).map((entry) => {
                const on = chosen.has(entry.id);
                return (
                  <Checkbox.Item
                    key={entry.id}
                    status={on ? 'checked' : 'unchecked'}
                    label={`${entry.categoryId === null ? t('transactions.uncategorized') : categoryName(entry.categoryId, { t, names })} · ${formatDate(entry.date, language)} · ${money(entry.amountMinor)}`}
                    testID={`fund-entry-${entry.id}`}
                    onPress={() => {
                      setTyped(null);
                      const next = new Set(chosen);
                      if (on) next.delete(entry.id);
                      else next.add(entry.id);
                      setSelected(next);
                    }}
                  />
                );
              })}
            </Card>
          </View>
        ) : (
          <Text variant="bodyMedium" testID="fund-no-history">
            {t('occasion.fund.noHistory')}
          </Text>
        )}

        <TextInput
          mode="outlined"
          label={t('occasion.fund.target')}
          value={typed ?? (targetMinor === null || targetMinor === 0 ? '' : amountInputText(targetMinor))}
          keyboardType="decimal-pad"
          left={<TextInput.Affix text={moneyFormat.symbol} />}
          testID="fund-target"
          onChangeText={setTyped}
        />

        {weekly !== null && targetMinor !== null ? (
          <FadeSwap swapKey={String(weekly)}>
            <Card mode="contained" style={{ backgroundColor: theme.colors.primaryContainer }} testID="fund-weekly">
              <Card.Content style={styles.section}>
                <Text variant="headlineMedium" style={[styles.amount, { color: theme.colors.onPrimaryContainer }]}>
                  {t('occasion.fund.perWeek', { amount: money(weekly) })}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onPrimaryContainer }}>
                  {t(start.weeks === 1 ? 'occasion.fund.covers.one' : 'occasion.fund.covers', { target: money(targetMinor), weeks: count(start.weeks, language) })}
                </Text>
                <AnimatedBar percent={Math.min(100, Math.round((100 * 1) / Math.max(1, start.weeks)))} color={theme.colors.primary} track={theme.colors.surface} />
              </Card.Content>
            </Card>
          </FadeSwap>
        ) : null}
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('occasion.fund.label')}
        </Text>
      </ScrollView>
      <Surface elevation={2} style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        {error !== null ? <HelperText type="error">{error}</HelperText> : null}
        <ActionButton
          kind="leave"
          icon="piggy-bank-outline"
          label={t('occasion.fund.save')}
          busyLabel={t('action.saving')}
          failedLabel={t('action.saveFailed')}
          reason={error ?? undefined}
          status={saving ? 'busy' : error !== null ? 'failed' : 'idle'}
          disabled={!targetOk}
          contentStyle={styles.saveContent}
          testID="fund-save"
          onPress={save}
        />
      </Surface>
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 16 },
  section: { gap: 8 },
  amount: { fontWeight: '700' },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
  saveContent: { minHeight: 52 },
});
