import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, FAB, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeInDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { useStateToast } from '@/components/use-state-toast';
import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { formatAmount } from '@/domain/money/money';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { LimitStatus } from '@/services/limit-service';
import { useGroupService, useLedgerService, useLimitService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { MeterBar } from './limit-meter';
import { limitTargetLabel } from './limit-target';

interface Loaded {
  readonly statuses: readonly LimitStatus[];
  readonly categories: readonly Category[];
  readonly groups: readonly CategoryGroup[];
}

/** Set by the set-limit screen after a removal, so this screen can offer Undo when it shows again. */
export const removedLimitUndo: { undoId: string | null } = { undoId: null };

/** Settings › Limits (D-113): every limit with this period's spend; tap to change it. */
export function LimitsScreen() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const limits = useLimitService();
  const groupsService = useGroupService();
  const ledger = useLedgerService();
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ready'; loaded: Loaded }>({ status: 'loading' });
  const [undoId, setUndoId] = useState<string | null>(null);

  const load = useCallback(() => {
    if (removedLimitUndo.undoId !== null) {
      setUndoId(removedLimitUndo.undoId);
      removedLimitUndo.undoId = null;
    }
    const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
    Promise.all([limits.list(weekStart), ledger.listExpenseCategories(), groupsService.listGroups()]).then(
      ([statuses, categories, groups]) => setState({ status: 'ready', loaded: { statuses, categories, groups } }),
      () => setState({ status: 'error' }),
    );
  }, [limits, ledger, groupsService, weekStartSetting]);
  useFocusEffect(load);

  const money = (minor: number) => formatAmount(minor, moneyFormat);

  useStateToast(
    undoId === null
      ? null
      : {
          key: undoId,
          message: t('limits.removed'),
          tone: 'neutral',
          action: {
            label: t('common.undo'),
            onPress: () => {
              setUndoId(null);
              limits.undoRemove(undoId).then(load, load);
            },
          },
        },
    () => setUndoId(null),
  );

  if (state.status === 'loading') return <StateView loading title={t('limits.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('learned.error')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const { statuses, categories, groups } = state.loaded;

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]} testID="limits-screen">
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 96 }]}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('limits.intro')}
        </Text>
        {statuses.length === 0 ? (
          <StateView icon="gauge-empty" title={t('limits.empty')} body={t('limits.empty.body')} testID="limits-empty" />
        ) : (
          statuses.map((status, index) => {
            const name = limitTargetLabel(status.limit, categories, groups, t);
            const period = t(status.limit.period === 'month' ? 'limits.period.month.short' : 'limits.period.week.short');
            const past = status.spentMinor - status.limit.amountMinor;
            return (
              <MotionView key={status.limit.id} entering={FadeInDown.delay(index * 40).duration(220).reduceMotion(ReduceMotion.System)}>
                <Surface mode="flat" elevation={1} style={styles.card}>
                  <TouchableRipple
                    borderless
                    style={styles.ripple}
                    accessibilityRole="button"
                    testID={`limit-row-${status.limit.id}`}
                    onPress={() => router.push({ pathname: '/settings/limit', params: { id: status.limit.id } })}>
                    <View style={styles.inner}>
                      <View style={styles.row}>
                        <Text variant="titleSmall" style={styles.flex}>
                          {name}
                        </Text>
                        <Text variant="labelLarge">{`${formatCount(status.percent, language)}%`}</Text>
                      </View>
                      <MeterBar percent={status.percent} tone={status.tone} />
                      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {[
                          t('limits.status', { spent: money(status.spentMinor), limit: money(status.limit.amountMinor), period }),
                          past > 0 ? t('limits.pastBy', { amount: money(past) }) : t('limits.left', { left: money(-past) }),
                        ].join(' · ')}
                      </Text>
                      {status.projectedMinor !== null && status.projectedMinor > status.limit.amountMinor && past < 0 ? (
                        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                          {t('limits.pace', { amount: money(status.projectedMinor) })}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableRipple>
                </Surface>
              </MotionView>
            );
          })
        )}
      </ScrollView>
      <FAB
        icon="plus"
        label={t('limits.add')}
        style={[styles.fab, { bottom: insets.bottom + 16 }]}
        testID="limits-add"
        onPress={() => router.push('/settings/limit')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12 },
  card: { borderRadius: 12 },
  ripple: { borderRadius: 12 },
  inner: { padding: 14, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  fab: { position: 'absolute', right: 16 },
});
