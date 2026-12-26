import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Portal } from 'react-native-paper';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { EASE_OUT } from '@/theme/easing';
import { DURATION, GESTURE_SPRING } from '@/theme/motion';
import { useAppColors } from '@/theme/theme';

/** A drag down past this many points, or a quick flick, closes the sheet. */
const CLOSE_DISTANCE = 120;
const CLOSE_VELOCITY = 900;

/**
 * A flat bottom sheet (docs/ui-rules.md §5): drawn in a Portal, slides up in 220 ms with the
 * backdrop fading in, and closes by tapping the backdrop, Android Back, or dragging it down,
 * settling with a damped spring when let go short. Only `transform` and `opacity` animate. With
 * reduced motion it appears and goes without sliding.
 */
export function BottomSheet({
  visible,
  onDismiss,
  children,
  testID,
  accessibilityLabel,
  dragToClose = true,
}: {
  visible: boolean;
  onDismiss: () => void;
  children: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  /** False when the content needs vertical drags itself (a system wheel); the sheet then has no handle. */
  dragToClose?: boolean;
}) {
  const colors = useAppColors();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  // Stays mounted while it slides out. Set during render (not in an effect) when it opens.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  if (!visible && mounted && reduceMotion) setMounted(false);
  const offset = useSharedValue(height);
  const drag = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      drag.set(0);
      offset.set(height);
      offset.set(reduceMotion ? 0 : withTiming(0, { duration: DURATION.sheet, easing: EASE_OUT }));
      return;
    }
    if (reduceMotion) return;
    offset.set(
      withTiming(height, { duration: DURATION.sheet, easing: EASE_OUT }, (finished) => {
        if (finished === true) scheduleOnRN(setMounted, false);
      }),
    );
  }, [visible, height, reduceMotion, offset, drag]);

  useEffect(() => {
    if (!visible) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onDismiss();
      return true;
    });
    return () => subscription.remove();
  }, [visible, onDismiss]);

  const pan = usePanGesture({
    enabled: dragToClose,
    activeOffsetY: 8,
    failOffsetX: [-16, 16],
    onUpdate: (event) => {
      'worklet';
      drag.set(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      'worklet';
      if (event.translationY > CLOSE_DISTANCE || event.velocityY > CLOSE_VELOCITY) {
        scheduleOnRN(onDismiss);
      } else {
        drag.set(reduceMotion ? 0 : withSpring(0, GESTURE_SPRING));
      }
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() + drag.get() }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - (offset.get() + drag.get()) / height) }));

  if (!mounted) return null;
  return (
    <Portal>
      <View style={StyleSheet.absoluteFill} testID={testID === undefined ? undefined : `${testID}-host`}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop }, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onDismiss} testID={testID === undefined ? undefined : `${testID}-backdrop`} />
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              { backgroundColor: colors.surface, borderColor: colors.outlineVariant, paddingBottom: insets.bottom + 16, maxHeight: height - insets.top - 24 },
              sheetStyle,
            ]}
            testID={testID}>
            {dragToClose ? <View style={[styles.handle, { backgroundColor: colors.outlineVariant }]} /> : <View style={styles.noHandle} />}
            {children}
          </Animated.View>
        </GestureDetector>
      </View>
    </Portal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 12,
  },
  noHandle: {
    height: 12,
  },
});
