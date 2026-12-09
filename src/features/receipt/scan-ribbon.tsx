import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

/** Emphasized-decelerate, the Material 3 curve for things that arrive. */
const ARRIVE = Easing.bezier(0.05, 0.7, 0.1, 1);
const ROW_PX = 4;
const MIN_FILL_PX = 6;

export interface ScanRibbonProps {
  /** Rail height in pixels. */
  readonly height: number;
  readonly rowCount: number;
  /** Row indexes where a gap the user accepted begins. */
  readonly gapRows: readonly number[];
  readonly totalFound: boolean;
  /** Changes each time a frame did not join, to shake the rail once. */
  readonly missKey: number;
  readonly colors: { readonly track: string; readonly fill: string; readonly gap: string; readonly cap: string };
}

/**
 * A rail along the edge of the camera that grows as rows are read: the user sees that the scan
 * is working and roughly how far it has come. Gaps show as notches; the total puts a cap on it.
 * Purely visual: the same facts are in the hint and the counts, and it is hidden from screen readers.
 */
export function ScanRibbon({ height, rowCount, gapRows, totalFound, missKey, colors }: ScanRibbonProps) {
  const reduceMotion = useReducedMotion();
  // Rows are drawn at a fixed pitch until the rail is full, then squeezed to fit.
  const scale = rowCount * ROW_PX > height ? height / (rowCount * ROW_PX) : 1;
  const target = rowCount === 0 ? 0 : Math.max(MIN_FILL_PX, rowCount * ROW_PX * scale);
  const fill = useSharedValue(0);
  const shake = useSharedValue(0);

  useEffect(() => {
    fill.set(reduceMotion ? target : withTiming(target, { duration: 240, easing: ARRIVE }));
  }, [fill, reduceMotion, target]);

  useEffect(() => {
    if (missKey === 0 || reduceMotion) return;
    shake.set(
      withSequence(
        withTiming(-4, { duration: 40 }),
        withTiming(4, { duration: 50 }),
        withTiming(-2, { duration: 40 }),
        withTiming(0, { duration: 40 }),
      ),
    );
  }, [missKey, reduceMotion, shake]);

  const fillStyle = useAnimatedStyle(() => ({ height: fill.get() }));
  const railStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  return (
    <Animated.View
      style={[styles.rail, { height, backgroundColor: colors.track }, railStyle]}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      testID="capture-ribbon">
      <Animated.View style={[styles.fill, { backgroundColor: colors.fill }, fillStyle]} />
      {gapRows.map((row) => (
        <View key={row} style={[styles.notch, { top: Math.min(height - 4, row * ROW_PX * scale), backgroundColor: colors.gap }]} />
      ))}
      {totalFound ? <View style={[styles.cap, { top: Math.max(0, Math.min(height, target) - 6), backgroundColor: colors.cap }]} /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  rail: {
    width: 10,
    borderRadius: 5,
    overflow: 'visible',
  },
  fill: {
    width: '100%',
    borderRadius: 5,
  },
  notch: {
    position: 'absolute',
    left: -4,
    right: -4,
    height: 4,
    borderRadius: 2,
  },
  cap: {
    position: 'absolute',
    left: -3,
    right: -3,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#000000',
  },
});
