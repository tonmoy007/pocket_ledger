import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { meterTone } from '@/domain/limits/limits';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { LimitCard } from '@/services/limit-service';
import { useGroupService, useLedgerService, useLimitService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

import { MeterBar } from './limit-meter';
import { limitTargetLabel } from './limit-target';

/**
 * The one limit card on Home (D-115, D-143), in the Spending Memory insight slot. Checked each time
 * Home loads (app open and after a save). Never red, never "overspent" (D-117).
 */
export function HomeLimitCard({ version, money, onShown }: { version: number; money: (minor: number) => string; onShown?: (shown: boolean) => void }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const limits = useLimitService();
  const groupsService = useGroupService();
  const ledger = useLedgerService();
  const weekStartSetting = useSettingsStore((state) => state.weekStart);
  const [card, setCard] = useState<LimitCard | null>(null);
  const [names, setNames] = useState<{ categories: readonly Category[]; groups: readonly CategoryGroup[] }>({ categories: [], groups: [] });

  useEffect(() => {
    let cancelled = false;
    const weekStart = resolveWeekStart(weekStartSetting, getDeviceFirstWeekday());
    Promise.all([limits.homeCard(weekStart), ledger.listExpenseCategories(), groupsService.listGroups()]).then(
      ([found, categories, groups]) => {
        if (cancelled) return;
        setNames({ categories, groups });
        setCard(found);
        onShown?.(found !== null);
      },
      // A limit card is a hint; Home works without it.
      () => {
        if (cancelled) return;
        setCard(null);
        onShown?.(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [limits, ledger, groupsService, weekStartSetting, version, onShown]);

  if (card === null) return null;
  const name = limitTargetLabel(card.limit, names.categories, names.groups, t);
  const period = t(card.limit.period === 'month' ? 'limits.period.month.short' : 'limits.period.week.short');
  const title =
    card.level === 'close'
      ? t('limits.card.close', { name, percent: formatCount(card.percent, language) })
      : card.level === 'pace'
        ? t('limits.card.pace', { name, amount: money(card.projectedMinor ?? card.spentMinor) })
        : t(`limits.card.${card.level}`, { name });
  const putAway = () => {
    const shown = card;
    setCard(null);
    limits.putAway(shown.limit.id, shown.range.from).then(
      () => onShown?.(false),
      () => setCard(shown),
    );
  };

  return (
    <MotionView entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)} exiting={FadeOut.duration(160).reduceMotion(ReduceMotion.System)}>
      <Card mode="contained" testID="home-limit-card">
        <Card.Content style={styles.content}>
          <View style={styles.row}>
            <Icon source={card.level === 'pace' ? 'speedometer' : 'gauge-full'} size={20} />
            <Text variant="titleSmall" style={styles.flex} testID="home-limit-title">
              {title}
            </Text>
          </View>
          <MeterBar percent={card.percent} tone={meterTone(card.percent)} />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {card.pastByMinor > 0
              ? t('limits.card.past', { amount: money(card.pastByMinor) })
              : t('limits.card.detail', { spent: money(card.spentMinor), limit: money(card.limit.amountMinor), period })}
          </Text>
        </Card.Content>
        <Card.Actions>
          <Button testID="home-limit-hide" onPress={putAway}>
            {t(card.limit.period === 'month' ? 'limits.card.hide.month' : 'limits.card.hide.week')}
          </Button>
          {card.pastByMinor > 0 ? (
            <Button testID="home-limit-keep" onPress={putAway}>
              {t('limits.card.keep')}
            </Button>
          ) : null}
          <Button mode="contained-tonal" testID="home-limit-raise" onPress={() => router.push({ pathname: '/settings/limit', params: { id: card.limit.id } })}>
            {t('limits.card.raise')}
          </Button>
        </Card.Actions>
      </Card>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  content: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
});
