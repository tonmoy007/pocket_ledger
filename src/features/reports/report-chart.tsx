import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { withAlpha } from '@/theme/color';
import { EASE_OUT } from '@/theme/easing';
import { useAppColors } from '@/theme/theme';

export interface ChartColumn {
  readonly key: string;
  /** Bar height, in the same unit for every column (integer poisha). */
  readonly value: number;
  readonly label: string;
  /** Written above the bar, for charts of a few columns. */
  readonly valueLabel?: string;
  /** Read out by screen readers; the chart itself carries nothing the text does not. */
  readonly accessibilityLabel: string;
  /** Drawn lighter: a day after today, or a period that is not the one being shown. */
  readonly dim?: boolean;
  /** Bold label: today, or the period being shown in a trend. */
  readonly mark?: boolean;
}

interface ReportChartProps {
  readonly columns: readonly ChartColumn[];
  readonly color: string;
  readonly selected: string | null;
  readonly onSelect: (key: string) => void;
  readonly height?: number;
  /** A value drawn as a line across the bars, for example the average. */
  readonly reference?: number;
  readonly testID?: string;
}

/** Room above the bars for the amounts of `valueLabel`. */
const VALUE_ROOM = 18;

/**
 * A small bar chart drawn with views: bars grow in once (not with reduce motion), a tap selects a
 * column. Heights are proportions for drawing only; amounts are always written next to it.
 */
export function ReportChart({ columns, color, selected, onSelect, height = 120, reference, testID }: ReportChartProps) {
  const colors = useAppColors();
  const max = columns.reduce((top, column) => Math.max(top, column.value), 0);
  const dense = columns.length > 14;
  const labelled = columns.some((column) => column.valueLabel !== undefined);
  return (
    <View testID={testID}>
      <View style={labelled ? styles.valueRoom : null}>
        <View style={[styles.plot, { height, borderBottomColor: colors.outlineVariant }]}>
          <View style={[styles.gridLine, { top: 0, backgroundColor: colors.outlineVariant }]} />
          <View style={[styles.gridLine, { top: height / 2, backgroundColor: colors.outlineVariant }]} />
          {columns.map((column, index) => {
            const isSelected = selected === column.key;
            const faded = selected !== null && !isSelected;
            const percent = max > 0 ? (column.value / max) * 100 : 0;
            return (
              <Pressable
                key={column.key}
                style={[styles.column, isSelected ? { backgroundColor: withAlpha(colors.onSurface, 0.08) } : null]}
                accessibilityRole="button"
                accessibilityLabel={column.accessibilityLabel}
                accessibilityState={{ selected: isSelected }}
                hitSlop={{ top: 8, bottom: 20 }}
                testID={`${testID ?? 'chart'}-bar-${index}`}
                onPress={() => onSelect(column.key)}>
                <GrowBar percent={percent} color={color} opacity={faded ? 0.35 : column.dim ? 0.45 : 1} delay={Math.min(index, 30) * 12} thin={dense} />
                {column.valueLabel ? (
                  <Text
                    variant="labelSmall"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.value, { bottom: `${percent}%`, color: column.mark ? colors.onSurface : colors.onSurfaceVariant, fontWeight: column.mark ? '700' : '400' }]}>
                    {column.valueLabel}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
          {reference !== undefined && max > 0 ? (
            <View
              style={[styles.reference, { bottom: `${Math.min(100, (reference / max) * 100)}%`, backgroundColor: colors.onSurface }]}
              testID={`${testID ?? 'chart'}-reference`}
            />
          ) : null}
        </View>
      </View>
      <View style={styles.labels} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {columns.map((column) => (
          <View key={column.key} style={styles.labelCell}>
            {/* In a month of bars a label is wider than its bar, so it may stick out on both sides. */}
            <Text
              variant="labelSmall"
              numberOfLines={1}
              adjustsFontSizeToFit={!dense}
              style={[
                styles.label,
                dense ? styles.labelWide : null,
                {
                  color: selected === column.key || column.mark ? colors.onSurface : colors.onSurfaceVariant,
                  fontWeight: selected === column.key || column.mark ? '700' : '400',
                },
              ]}>
              {column.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function GrowBar({ percent, color, opacity, delay, thin }: { percent: number; color: string; opacity: number; delay: number; thin: boolean }) {
  const reduceMotion = useReducedMotion();
  const grown = useSharedValue(0);
  const target = Math.max(0, Math.min(100, percent));
  useEffect(() => {
    grown.set(reduceMotion ? target : withDelay(delay, withTiming(target, { duration: 420, easing: EASE_OUT })));
  }, [target, reduceMotion, delay, grown]);
  const style = useAnimatedStyle(() => ({ height: `${grown.get()}%` }));
  // A zero still shows a hairline, so an empty day reads as "nothing" rather than "missing".
  return (
    <View style={[styles.barTrack, thin ? styles.barThin : styles.barWide]}>
      <Animated.View style={[styles.bar, thin ? styles.barThinEnd : null, { backgroundColor: color, opacity, minHeight: 2 }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({
  valueRoom: { paddingTop: VALUE_ROOM },
  plot: { flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: StyleSheet.hairlineWidth },
  gridLine: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, opacity: 0.6 },
  reference: { position: 'absolute', left: 0, right: 0, height: 1, opacity: 0.7, pointerEvents: 'none' },
  column: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', borderRadius: 6 },
  barTrack: { height: '100%', justifyContent: 'flex-end' },
  barThin: { width: '74%', maxWidth: 10 },
  barWide: { width: '60%', maxWidth: 28 },
  bar: { width: '100%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barThinEnd: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  value: { position: 'absolute', left: 0, right: 0, textAlign: 'center', paddingBottom: 2, fontVariant: ['tabular-nums'] },
  labels: { flexDirection: 'row', marginTop: 4 },
  labelCell: { flex: 1, alignItems: 'center' },
  label: { fontSize: 11, textAlign: 'center', fontVariant: ['tabular-nums'] },
  labelWide: { width: 28, maxWidth: 28 },
});
