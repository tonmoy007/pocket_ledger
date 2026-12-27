import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { Icon, Text } from 'react-native-paper';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { EASE_OUT } from '@/theme/easing';
import { DURATION, GESTURE_SPRING, SWIPE } from '@/theme/motion';
import { useAppColors } from '@/theme/theme';

import { swipeRelease } from './swipe-release';

export interface SwipeAction {
  readonly icon: string;
  readonly label: string;
  /** `danger` for a delete; `quiet` for something that only stops or hides. */
  readonly tone: 'danger' | 'quiet';
  /** Resolves true when the row is gone; false brings the row back. */
  readonly run: () => Promise<boolean>;
}

/** Only one row is open at a time: opening another closes this one. */
let closeOpenRow: (() => void) | null = null;

/**
 * A list row that swipes left (D-255): a short swipe shows one action, a long one does it at once.
 * The caller offers Undo, so nothing is asked first. A swipe cannot be reached with a screen
 * reader, so every row that uses this also names the same action with `rowActionProps`.
 */
export function SwipeRow({
  rowKey,
  action,
  children,
  style,
  testID,
}: {
  /** Identity of what the row shows: a recycled row starts closed. */
  rowKey: string;
  /** Null when this row cannot be swiped. */
  action: SwipeAction | null;
  children: ReactNode;
  /** The row's own background and corners, so the action never shows through. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const colors = useAppColors();
  const reduceMotion = useReducedMotion();
  const screen = useWindowDimensions().width;
  const [width, setWidth] = useState(screen);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = openKey === rowKey;
  const offset = useSharedValue(0);
  const start = useSharedValue(0);
  const busy = useRef(false);

  const close = useCallback(() => {
    setOpenKey(null);
    offset.set(reduceMotion ? 0 : withSpring(0, GESTURE_SPRING));
  }, [offset, reduceMotion]);

  // Lists reuse a row's view for another item, which must not start half open.
  useLayoutEffect(() => {
    offset.set(0);
    busy.current = false;
  }, [rowKey, offset]);
  useEffect(
    () => () => {
      if (closeOpenRow === close) closeOpenRow = null;
    },
    [close],
  );

  const begin = () => {
    if (closeOpenRow !== null && closeOpenRow !== close) closeOpenRow();
    closeOpenRow = close;
  };

  const run = () => {
    if (action === null || busy.current) return;
    busy.current = true;
    if (closeOpenRow === close) closeOpenRow = null;
    void Haptics.selectionAsync().catch(() => undefined);
    offset.set(reduceMotion ? -width : withTiming(-width, { duration: DURATION.list, easing: EASE_OUT }));
    action.run().then(
      (gone) => {
        busy.current = false;
        if (!gone) close();
        // The list keeps the view for later: after Undo it may show this same row again.
        else setTimeout(() => offset.set(0), DURATION.list * 2);
      },
      () => {
        busy.current = false;
        close();
      },
    );
  };

  const settle = (next: 'closed' | 'open' | 'run') => {
    if (next === 'run') run();
    else if (next === 'closed') close();
    else {
      setOpenKey(rowKey);
      offset.set(reduceMotion ? -SWIPE.open : withSpring(-SWIPE.open, GESTURE_SPRING));
    }
  };

  const pan = usePanGesture({
    enabled: action !== null,
    // Closed, only a drag to the left counts, so the iPhone's swipe back still works.
    activeOffsetX: open ? [-SWIPE.start, SWIPE.start] : -SWIPE.start,
    failOffsetY: [-SWIPE.start, SWIPE.start],
    onActivate: () => {
      'worklet';
      start.set(offset.get());
      scheduleOnRN(begin);
    },
    onUpdate: (event) => {
      'worklet';
      offset.set(Math.min(0, Math.max(-width, start.get() + event.translationX)));
    },
    onDeactivate: (event) => {
      'worklet';
      scheduleOnRN(settle, event.canceled ? 'closed' : swipeRelease(start.get() + event.translationX, event.velocityX, width));
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  // Hidden while closed, so no colour shows at the row's rounded corners.
  const behindStyle = useAnimatedStyle(() => ({ opacity: offset.get() < 0 ? 1 : 0 }));

  if (action === null) return <View style={style}>{children}</View>;
  const danger = action.tone === 'danger';
  const ink = danger ? colors.onErrorContainer : colors.onSecondaryContainer;
  return (
    <View style={styles.clip} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Animated.View
        style={[StyleSheet.absoluteFill, styles.behind, style, { backgroundColor: danger ? colors.errorContainer : colors.secondaryContainer }, behindStyle]}
        pointerEvents={open ? 'auto' : 'none'}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        <Pressable style={styles.action} testID={testID} onPress={run}>
          <Icon source={action.icon} size={22} color={ink} />
          <Text variant="labelMedium" numberOfLines={1} style={{ color: ink }}>
            {action.label}
          </Text>
        </Pressable>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[style, rowStyle]}>
          {children}
          {/* While open, a tap on the row closes it instead of opening the entry. */}
          {open ? <Pressable style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no" onPress={close} /> : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  behind: { flexDirection: 'row', justifyContent: 'flex-end' },
  action: { width: SWIPE.open, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
});
