import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { FULL_CROP, MIN_CROP_HEIGHT, moveCropEdge, type Crop, type CropEdge } from '@/domain/receipt/photo-crop';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { withAlpha } from '@/theme/color';
import { EASE_OUT } from '@/theme/easing';
import { DURATION } from '@/theme/motion';
import { useAppColors } from '@/theme/theme';

const HANDLE_HEIGHT = 48;
const HANDLE_WIDTH = 132;
const LINE = 2;
/** One step for a screen reader's "increase" and "decrease". */
const STEP = 0.05;

export interface CropFrameProps {
  readonly crop: Crop;
  /** Height of the area the frame lies over, in points. */
  readonly height: number;
  readonly disabled?: boolean;
  /** How far the edges can go, so that neither ends up under a button. */
  readonly limits?: Crop;
  /** Called when an edge is let go. */
  readonly onChange: (crop: Crop) => void;
  readonly testID: string;
}

/**
 * Two edges to drag over the camera or a photo. What lies outside them is dimmed and is not read.
 * Fills its parent, which must be `height` tall. Touches between the handles go through.
 */
export function CropFrame({ crop, height, disabled = false, limits = FULL_CROP, onChange, testID }: CropFrameProps) {
  const colors = useAppColors();
  const reduceMotion = useReducedMotion();
  const top = useSharedValue(crop.top * height);
  const bottom = useSharedValue(crop.bottom * height);

  useEffect(() => {
    // After a drag the edge is already there; this moves it for a screen reader's step.
    const go = (to: number) => (reduceMotion ? to : withTiming(to, { duration: DURATION.filter, easing: EASE_OUT }));
    top.set(go(crop.top * height));
    bottom.set(go(crop.bottom * height));
  }, [bottom, crop.bottom, crop.top, height, reduceMotion, top]);

  const topDim = useAnimatedStyle(() => ({ transform: [{ translateY: top.get() - height }] }));
  const bottomDim = useAnimatedStyle(() => ({ transform: [{ translateY: bottom.get() }] }));
  const dim = { height, backgroundColor: withAlpha(colors.scrim, 0.55) };

  return (
    <View style={styles.area} pointerEvents="box-none" testID={testID}>
      <Animated.View style={[styles.dim, dim, topDim]} pointerEvents="none" />
      <Animated.View style={[styles.dim, dim, bottomDim]} pointerEvents="none" />
      <Edge edge="top" own={top} other={bottom} crop={crop} height={height} limits={limits} disabled={disabled} onChange={onChange} testID={`${testID}-top`} />
      <Edge edge="bottom" own={bottom} other={top} crop={crop} height={height} limits={limits} disabled={disabled} onChange={onChange} testID={`${testID}-bottom`} />
    </View>
  );
}

interface EdgeProps extends Required<CropFrameProps> {
  readonly edge: CropEdge;
  /** This edge and the opposite one, in points from the top of the area. */
  readonly own: SharedValue<number>;
  readonly other: SharedValue<number>;
}

function Edge({ edge, own, other, crop, height, limits, disabled, onChange, testID }: EdgeProps) {
  const { t, language } = useTranslation();
  const colors = useAppColors();
  const from = useSharedValue(0);
  const apart = MIN_CROP_HEIGHT * height;
  const highest = limits.top * height;
  const lowest = limits.bottom * height;
  const isTop = edge === 'top';

  const letGo = (to: number) => onChange(moveCropEdge(crop, edge, to / height, limits));

  const pan = usePanGesture({
    enabled: !disabled,
    onActivate: () => {
      'worklet';
      from.set(own.get());
    },
    onUpdate: (event) => {
      'worklet';
      const to = from.get() + event.translationY;
      own.set(isTop ? Math.max(highest, Math.min(to, other.get() - apart)) : Math.min(lowest, Math.max(to, other.get() + apart)));
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(letGo, own.get());
    },
  });

  const place = useAnimatedStyle(() => ({ transform: [{ translateY: own.get() }] }));

  return (
    <Animated.View style={[styles.edge, place]} pointerEvents="box-none">
      <View style={[styles.line, { backgroundColor: colors.primary }]} pointerEvents="none" />
      <GestureDetector gesture={pan}>
        {/* The handle lies inside the frame, so the buttons above and below never cover it. */}
        <View
          style={[styles.handle, isTop ? styles.handleBelow : styles.handleAbove]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t(isTop ? 'capture.frame.top' : 'capture.frame.bottom')}
          accessibilityValue={{ text: `${formatCount(Math.round(crop[edge] * 100), language)}%` }}
          accessibilityState={{ disabled }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (disabled) return;
            onChange(moveCropEdge(crop, edge, crop[edge] + (nativeEvent.actionName === 'increment' ? STEP : -STEP), limits));
          }}
          testID={testID}>
          <View style={[styles.grip, { backgroundColor: colors.primary }]} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  area: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  dim: { position: 'absolute', top: 0, left: 0, right: 0 },
  edge: { position: 'absolute', top: 0, left: 0, right: 0, height: 0, alignItems: 'center', overflow: 'visible' },
  line: { position: 'absolute', top: -LINE / 2, left: 0, right: 0, height: LINE },
  handle: { position: 'absolute', height: HANDLE_HEIGHT, width: HANDLE_WIDTH, alignItems: 'center' },
  handleBelow: { top: 0, justifyContent: 'flex-start' },
  handleAbove: { top: -HANDLE_HEIGHT, justifyContent: 'flex-end' },
  grip: { width: 56, height: 10, borderRadius: 5 },
});
