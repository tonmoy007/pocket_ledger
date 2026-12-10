import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const EASE_OUT = Easing.out(Easing.cubic);

export interface ChartColumn {
  readonly key: string;
  /** Bar heights, in the same unit for every column (integer poisha). */
  readonly values: readonly number[];
  readonly label: string;
  /** Read out by screen readers; the chart itself carries nothing the text does not. */
  readonly accessibilityLabel: string;
  /** Drawn lighter: a day after today. */
  readonly dim?: boolean;
  /** Underlined label: today, or the selected period in a trend. */
  readonly mark?: boolean;
}

interface ReportChartProps {
  readonly columns: readonly ChartColumn[];
  /** One colour per value of a column (for example spent, then received). */
  readonly colors: readonly string[];
  readonly selected: string | null;
  readonly onSelect: (key: string) => void;
  readonly height?: number;
  /** Written above the bars, for example the tallest amount. */
  readonly topLabel?: string;
  readonly testID?: string;
}

/**
 * A small bar chart drawn with views: bars grow in once (not with reduce motion), a tap selects a
 * column. Heights are proportions for drawing only; amounts are always written next to it.
 */
export function ReportChart({ columns, colors, selected, onSelect, height = 132, topLabel, testID }: ReportChartProps) {
  const theme = useTheme();
  const max = columns.reduce((top, column) => column.values.reduce((m, value) => (value > m ? value : m), top), 0);
  const dense = columns.length > 14;
  return (
    <View testID={testID}>
      {topLabel ? (
        <Text variant="labelSmall" style={[styles.topLabel, { color: theme.colors.onSurfaceVariant }]}>
          {topLabel}
        </Text>
      ) : null}
      <View style={[styles.plot, { height, borderBottomColor: theme.colors.outlineVariant }]}>
        <View style={[styles.gridLine, { top: 0, backgroundColor: theme.colors.outlineVariant }]} />
        <View style={[styles.gridLine, { top: height / 2, backgroundColor: theme.colors.outlineVariant }]} />
        {columns.map((column, index) => {
          const isSelected = selected === column.key;
          const faded = selected !== null && !isSelected;
          return (
            <Pressable
              key={column.key}
              style={[styles.column, isSelected ? { backgroundColor: theme.colors.secondaryContainer } : null]}
              accessibilityRole="button"
              accessibilityLabel={column.accessibilityLabel}
              accessibilityState={{ selected: isSelected }}
              hitSlop={dense ? { top: 8, bottom: 8 } : 8}
              testID={`${testID ?? 'chart'}-bar-${index}`}
              onPress={() => onSelect(column.key)}>
              <View style={[styles.bars, { gap: dense ? 1 : 3 }]}>
                {column.values.map((value, valueIndex) => (
                  <GrowBar
                    key={valueIndex}
                    percent={max > 0 ? (value / max) * 100 : 0}
                    color={colors[valueIndex] ?? theme.colors.primary}
                    opacity={faded ? 0.35 : column.dim ? 0.5 : 1}
                    delay={Math.min(index, 30) * 12}
                    thin={dense}
                  />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.labels} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {columns.map((column) => (
          <View key={column.key} style={styles.labelCell}>
            <Text
              variant="labelSmall"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.label,
                {
                  color: selected === column.key ? theme.colors.primary : theme.colors.onSurfaceVariant,
                  fontWeight: selected === column.key || column.mark ? '700' : '400',
                  textDecorationLine: column.mark ? 'underline' : 'none',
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
      <Animated.View style={[styles.bar, { backgroundColor: color, opacity, minHeight: 2 }, style]} />
    </View>
  );
}

const styles = StyleSheet.create({
  topLabel: {
    marginBottom: 4,
    fontVariant: ['tabular-nums'],
  },
  plot: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    opacity: 0.6,
  },
  column: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
    borderRadius: 6,
  },
  bars: {
    flex: 1,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  barTrack: {
    height: '100%',
    justifyContent: 'flex-end',
  },
  barThin: {
    flex: 1,
    maxWidth: 10,
  },
  barWide: {
    flex: 1,
    maxWidth: 18,
  },
  bar: {
    width: '100%',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  labels: {
    flexDirection: 'row',
    marginTop: 4,
  },
  labelCell: {
    flex: 1,
    alignItems: 'center',
  },
  label: {
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
});
