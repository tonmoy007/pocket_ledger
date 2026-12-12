import { StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme } from 'react-native-paper';
import { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import type { MeterTone } from '@/domain/limits/limits';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { LimitMeter } from '@/services/limit-service';

/**
 * Teal below 80%, amber from 80%; never red (D-117). The words and the icon carry the meaning,
 * so the colour is never the only signal.
 */
export const METER_COLORS: Readonly<Record<MeterTone, string>> = { calm: '#2A9D8F', amber: '#E09F3E' };

export function MeterBar({ percent, tone, testID }: { percent: number; tone: MeterTone; testID?: string }) {
  const theme = useTheme();
  const width = `${Math.min(100, Math.max(0, percent))}%` as const;
  return (
    <View style={[styles.track, { backgroundColor: theme.colors.surfaceVariant }]} testID={testID}>
      <View style={[styles.fill, { width, backgroundColor: METER_COLORS[tone] }]} />
    </View>
  );
}

/** The live meters an entry would move (D-115): on the entry screen and the scan review. */
export function LimitMeters({ meters, labelOf, money }: { meters: readonly LimitMeter[]; labelOf: (meter: LimitMeter) => string; money: (minor: number) => string }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  if (meters.length === 0) return null;
  return (
    <MotionView entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={styles.list} testID="limit-meters">
      {meters.map((meter) => {
        const name = labelOf(meter);
        const period = t(meter.limit.period === 'month' ? 'limits.period.month.short' : 'limits.period.week.short');
        return (
          <View key={meter.limit.id} style={styles.meter} testID={`limit-meter-${meter.limit.id}`}>
            <View style={styles.row}>
              <Icon source={meter.tone === 'amber' ? 'gauge-full' : 'gauge'} size={18} />
              <Text variant="bodySmall" style={styles.flex}>
                {t('limits.meter.title', { name, period })}
              </Text>
              <Text variant="bodySmall">{`${formatCount(meter.percentAfter, language)}%`}</Text>
            </View>
            <MeterBar percent={meter.percentAfter} tone={meter.tone} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID={`limit-meter-text-${meter.limit.id}`}>
              {meter.pastByMinor > 0
                ? t('limits.meter.past', { amount: money(meter.pastByMinor) })
                : t('limits.meter.after', { after: money(meter.afterMinor), limit: money(meter.limitMinor), left: money(meter.leftAfterMinor) })}
            </Text>
          </View>
        );
      })}
    </MotionView>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  meter: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
});
