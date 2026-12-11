import { useCallback } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import type { Signal } from '@/domain/habit/how-am-i-doing';
import { formatCount } from '@/localization/format';
import { categoryName } from '@/features/insights/insight-copy';
import { useNameBook } from '@/features/insights/use-name-book';
import { Reveal } from '@/features/dashboard/motion';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useLoopService } from '@/services/use-services';

import { useLoaded } from './use-loaded';

const BAR_HEIGHT = 56;
const GROW = FadeIn.duration(260).reduceMotion(ReduceMotion.System);

interface SignalRow {
  readonly key: 'coverage' | 'planning' | 'preparedness' | 'worth' | 'runway';
  readonly icon: string;
  readonly signal: Signal;
}

/**
 * How am I doing (SRS §23.8): five private trends, no score, no grade, no comparison with other
 * people. Each signal says "not enough data yet" until it has its minimum.
 */
export function HowScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const loop = useLoopService();
  const load = useCallback(() => loop.how(), [loop]);
  const { state, reload } = useLoaded(load);
  const names = useNameBook(state.status);

  if (state.status === 'loading') return <StateView loading title={t('how.title')} />;
  if (state.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('how.loadError')}
        action={
          <Button mode="contained" onPress={reload}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const view = state.value;
  const rows: SignalRow[] = [
    { key: 'coverage', icon: 'wallet-outline', signal: view.coverage },
    { key: 'planning', icon: 'chart-donut', signal: view.planning },
    { key: 'preparedness', icon: 'calendar-star', signal: view.preparedness },
    { key: 'worth', icon: 'thumb-up-outline', signal: view.worth },
    { key: 'runway', icon: 'road-variant', signal: view.runway },
  ];

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} testID="how-screen">
      <Reveal index={0}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('how.intro')}
        </Text>
      </Reveal>
      {rows.map((row, index) => (
        <Reveal key={row.key} index={index + 1}>
          <Card mode="contained" testID={`how-${row.key}`}>
            <Card.Content style={styles.card}>
              <View style={styles.row}>
                <Icon source={row.icon} size={22} color={theme.colors.primary} />
                <Text variant="titleMedium" style={styles.flex}>
                  {t(`how.${row.key}.title` as TranslationKey)}
                </Text>
                {row.signal.status === 'ready' ? (
                  <Text variant="titleMedium" style={{ color: theme.colors.primary }}>
                    {row.key === 'runway'
                      ? t('how.days', { count: formatCount(row.signal.latest, language) })
                      : t('how.percent', { value: formatCount(row.signal.latest, language) })}
                  </Text>
                ) : null}
              </View>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {t(`how.${row.key}.body` as TranslationKey)}
              </Text>
              {row.signal.status === 'ready' ? (
                <Bars signal={row.signal} max={row.key === 'runway' ? Math.max(1, ...row.signal.points.map((point) => point.value)) : 100} label={t(`how.${row.key}.title` as TranslationKey)} />
              ) : (
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID={`how-${row.key}-empty`}>
                  {t('how.notEnough')}
                </Text>
              )}
            </Card.Content>
          </Card>
        </Reveal>
      ))}
      {view.worthByCategory.length > 0 ? (
        <Reveal index={rows.length + 1}>
          <Card mode="contained" testID="how-worth-categories">
            <Card.Content style={styles.card}>
              <Text variant="titleMedium">{t('how.worthBy.title')}</Text>
              {view.worthByCategory.map((item) => (
                <View key={item.categoryId} style={styles.row}>
                  <Text variant="bodyMedium" style={styles.flex}>
                    {categoryName(item.categoryId, { t, names })}
                  </Text>
                  <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                    {t('how.worthBy.row', { worth: formatCount(item.worth, language), total: formatCount(item.total, language) })}
                  </Text>
                </View>
              ))}
            </Card.Content>
          </Card>
        </Reveal>
      ) : null}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('how.private')}
      </Text>
    </ScrollView>
  );
}

/** A small bar trend; the newest bar is the strongest colour. Read as one label by a screen reader. */
function Bars({ signal, max, label }: { signal: Extract<Signal, { status: 'ready' }>; max: number; label: string }) {
  const theme = useTheme();
  const last = signal.points.length - 1;
  return (
    <View style={styles.bars} accessible accessibilityLabel={label}>
      {signal.points.map((point, index) => (
        <MotionView
          key={`${point.label}-${index}`}
          entering={GROW}
          style={[
            styles.bar,
            {
              height: Math.max(3, Math.round((Math.min(point.value, max) / max) * BAR_HEIGHT)),
              backgroundColor: index === last ? theme.colors.primary : theme.colors.primaryContainer,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: BAR_HEIGHT, marginTop: 4 },
  bar: { flex: 1, borderRadius: 4, maxWidth: 28 },
});
