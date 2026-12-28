import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';

import { daysBetween } from '@/domain/date/local-date';
import type { PricePoint } from '@/domain/shopping/item-prices';

const HEIGHT = 96;
/** Room for the dots and their rings at the edges. */
const PAD = 8;

interface PriceLineProps {
  /** Oldest first, at least two. Two shops on one day are two points. */
  readonly points: readonly PricePoint[];
  /** Index of the marked price. */
  readonly selected: number;
  /** The points of one shop stand out; null shows all alike. */
  readonly shopKey: string | null;
  readonly usual: { readonly priceMinor: number; readonly label: string };
  readonly onSelect: (index: number) => void;
  readonly highest: string;
  readonly lowest: string;
  readonly from: string;
  readonly to: string;
  readonly accessibilityLabel: string;
}

/**
 * What a unit cost over time, on true dates, with a dashed line at the usual price. A tap picks the
 * closest price, which is written below.
 * The scale runs from the lowest to the highest price, so both are named beside it.
 */
export function PriceLine({ points: days, selected, shopKey, usual, onSelect, highest, lowest, from, to, accessibilityLabel }: PriceLineProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  /** Only the press start says where on every platform; a scroll starts a press too, so it counts once released. */
  const touched = useRef(0);
  const prices = days.map((day) => day.priceMinor);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const start = days[0]?.date;
  const end = days.at(-1)?.date;
  const span = start === undefined || end === undefined ? 1 : Math.max(1, daysBetween(start, end));
  const yOf = (minor: number) => (high === low ? HEIGHT / 2 : PAD + ((high - minor) / (high - low)) * (HEIGHT - 2 * PAD));
  const points = days.map((day) => ({
    faded: shopKey !== null && day.merchantKey !== shopKey,
    x: PAD + ((start === undefined ? 0 : daysBetween(start, day.date)) / span) * Math.max(0, width - 2 * PAD),
    y: yOf(day.priceMinor),
  }));
  const muted = { color: theme.colors.onSurfaceVariant };
  const pick = (x: number) => {
    let best = 0;
    points.forEach((point, index) => {
      if (Math.abs(point.x - x) < Math.abs((points[best]?.x ?? 0) - x)) best = index;
    });
    onSelect(best);
  };
  return (
    <View testID="shopping-price-line">
      <Text variant="labelSmall" style={[styles.tabular, muted]}>
        {highest}
      </Text>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
        style={styles.plot}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onPressIn={(event) => {
          touched.current = event.nativeEvent.locationX;
        }}
        onPress={() => pick(touched.current)}>
        {width > 0 ? (
          <View pointerEvents="none">
            <Svg width={width} height={HEIGHT}>
              {(high === low ? [HEIGHT / 2] : [PAD, HEIGHT - PAD]).map((y) => (
                <Line key={y} x1={0} x2={width} y1={y} y2={y} stroke={theme.colors.outlineVariant} strokeWidth={StyleSheet.hairlineWidth} />
              ))}
              <Line x1={0} x2={width} y1={yOf(usual.priceMinor)} y2={yOf(usual.priceMinor)} stroke={theme.colors.onSurfaceVariant} strokeWidth={1} strokeDasharray="4 4" />
              <Polyline points={points.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke={shopKey === null ? theme.colors.primary : theme.colors.outlineVariant} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {points.map(({ x, y, faded }, index) => (
                <Circle key={index} cx={x} cy={y} r={index === selected ? 6 : 4} fill={faded ? theme.colors.outlineVariant : theme.colors.primary} stroke={theme.colors.surface} strokeWidth={2} />
              ))}
            </Svg>
          </View>
        ) : null}
      </Pressable>
      {high === low ? null : (
        <Text variant="labelSmall" style={[styles.tabular, muted]}>
          {lowest}
        </Text>
      )}
      <View style={styles.dates}>
        <Text variant="labelSmall" style={[styles.tabular, muted]}>
          {from}
        </Text>
        <Text variant="labelSmall" style={[styles.tabular, muted]}>
          {to}
        </Text>
      </View>
      <View style={styles.usual}>
        <Svg width={20} height={2}>
          <Line x1={0} x2={20} y1={1} y2={1} stroke={theme.colors.onSurfaceVariant} strokeWidth={1} strokeDasharray="4 4" />
        </Svg>
        <Text variant="labelMedium" style={[styles.tabular, muted]}>
          {usual.label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { height: HEIGHT },
  dates: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  usual: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  tabular: { fontVariant: ['tabular-nums'] },
});
