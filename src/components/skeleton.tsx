import { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from 'react-native-paper';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { EASE_OUT } from '@/theme/easing';

/** One pulse: fades down and back, opacity only. */
const PULSE_MS = 900;

/**
 * Skeleton placeholders shaped like the content they stand in for (owner's UX rules, 2026-12-13:
 * "placeholders that match the layout, no spinners"). A slow opacity pulse while loading, still
 * with reduced motion on. Hidden from screen readers; the caller keeps a text label for them.
 */
export function SkeletonBlock({ width, height, radius = 6, style }: { width: DimensionValue; height: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      opacity.value = 0.7;
      return;
    }
    opacity.value = withRepeat(withTiming(0.45, { duration: PULSE_MS, easing: EASE_OUT }), -1, true);
    return () => cancelAnimation(opacity);
  }, [opacity, reduceMotion]);

  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[{ width, height, borderRadius: radius, backgroundColor: theme.colors.surfaceVariant }, animated, style]}
    />
  );
}

/** A few text-line placeholders, the last one shorter, as a paragraph would end. */
export function SkeletonLines({ lines, lineHeight = 12, testID }: { lines: number; lineHeight?: number; testID?: string }) {
  return (
    <View style={styles.lines} testID={testID}>
      {Array.from({ length: lines }, (_, index) => (
        <SkeletonBlock key={index} width={index === lines - 1 && lines > 1 ? '60%' : '100%'} height={lineHeight} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  lines: { gap: 6 },
});
