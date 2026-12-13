import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { EASE_OUT } from '@/theme/easing';
import { DURATION, PRESS_SCALE } from '@/theme/motion';

/**
 * Small, quiet motion for Home. Every animation follows the system "reduce motion" setting,
 * and none of them carries information that the text does not also show.
 */

/** Slides a section up into place once, staggered by its position on the screen. */
export function Reveal({ index, style, children }: { index: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <MotionView
      style={style}
      entering={FadeInDown.duration(320)
        .delay(Math.min(index, 6) * 50)
        .easing(EASE_OUT)
        .reduceMotion(ReduceMotion.System)}>
      {children}
    </MotionView>
  );
}

/** Cross-fades its content whenever `swapKey` changes, so a new figure reads as new. */
export function FadeSwap({ swapKey, children }: { swapKey: string; children: ReactNode }) {
  return (
    <MotionView key={swapKey} entering={FadeIn.duration(DURATION.sheet).reduceMotion(ReduceMotion.System)}>
      {children}
    </MotionView>
  );
}

/** A thin bar that grows to `percent` (0–100) of its track. */
export function AnimatedBar({ percent, color, track, thin = false }: { percent: number; color: string; track: string; thin?: boolean }) {
  const reduceMotion = useReducedMotion();
  const width = useSharedValue(0);
  const target = Math.max(0, Math.min(100, percent));

  useEffect(() => {
    width.set(reduceMotion ? target : withTiming(target, { duration: 600, easing: EASE_OUT }));
  }, [target, reduceMotion, width]);

  const fill = useAnimatedStyle(() => ({ width: `${width.get()}%` }));

  return (
    <Animated.View style={[styles.track, thin && styles.thin, { backgroundColor: track }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Animated.View style={[styles.fill, thin && styles.thin, { backgroundColor: color }, fill]} />
    </Animated.View>
  );
}

/** A pressable that dips slightly under the finger: immediate feedback without a ripple on every surface. */
export function PressableScale({ style, children, ...props }: Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const pressed = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const to = (value: number) => {
    scale.set(reduceMotion ? 1 : withTiming(value, { duration: DURATION.press, easing: EASE_OUT }));
  };
  return (
    <Pressable {...props} style={styles.pressable} onPressIn={() => to(PRESS_SCALE)} onPressOut={() => to(1)}>
      <Animated.View style={[style, pressed]}>{children}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  thin: { height: 4, borderRadius: 2 },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: 3,
  },
  pressable: {
    flex: 1,
  },
});
