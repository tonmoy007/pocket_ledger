import { useIsFocused } from 'expo-router';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { useCaptureStore } from '@/stores/capture-store';
import { EASE_OUT } from '@/theme/easing';
import { TIDE } from '@/theme/motion';
import type { TideColors } from '@/theme/theme';

import { motifShapes, tideLevel, wavePath, type TideMotif } from './tide-geometry';

type Size = { readonly width: number; readonly height: number };

/** Loops `progress` from where it stands to 1, then 0 → 1 forever, linearly: a drift that resumes without a jump. */
function startDrift(progress: SharedValue<number>, period: number): void {
  const from = progress.value % 1;
  progress.value = withSequence(
    withTiming(1, { duration: Math.max(1, (1 - from) * period), easing: Easing.linear }),
    withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: period, easing: Easing.linear })), -1, false),
  );
}

/**
 * The living background of Home's money card (D-176, "Money tide"): a deep teal gradient, a faint
 * pattern, and two slow waves whose water line stands at the share of income spent. Saving an
 * entry moves the level and sends one sheen across. Everything is drawn once per layout and then
 * only translated on the UI thread. With reduced motion on, or while Home is out of view, the
 * waves stand still; the level then jumps instead of easing. It is decoration only: hidden from
 * screen readers and touches, and every figure is written on the card above it.
 */
export function MoneyTide({ share, colors, motif }: { share: number; colors: TideColors; motif: TideMotif }) {
  const [size, setSize] = useState<Size | null>(null);
  const reduceMotion = useReducedMotion();
  const focused = useIsFocused();
  const ledgerVersion = useCaptureStore((state) => state.ledgerVersion);
  const gradientId = `tide${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  const front = useSharedValue(0);
  const back = useSharedValue(0);
  // Far below the card until the first layout places it, so the water never flashes full.
  const level = useSharedValue(100_000);
  const sheen = useSharedValue(-1);
  const placed = useRef(false);
  const seenVersion = useRef(ledgerVersion);

  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const moving = focused && !reduceMotion && width > 0;
  const target = height > 0 ? tideLevel(share, height) : 0;

  const shapes = useMemo(
    () => (width > 0 ? { front: wavePath(width, height, 2), back: wavePath(width, height, 3), motif: motifShapes(motif, width, height) } : null),
    [width, height, motif],
  );

  useEffect(() => {
    if (!moving) {
      cancelAnimation(front);
      cancelAnimation(back);
      return;
    }
    startDrift(front, TIDE.driftFront);
    startDrift(back, TIDE.driftBack);
    return () => {
      cancelAnimation(front);
      cancelAnimation(back);
    };
  }, [moving, front, back]);

  useEffect(() => {
    if (height <= 0) return;
    if (!placed.current || reduceMotion || !focused) {
      level.value = target;
      placed.current = true;
      return;
    }
    level.value = withTiming(target, { duration: TIDE.level, easing: EASE_OUT });
  }, [target, height, reduceMotion, focused, level]);

  useEffect(() => {
    if (seenVersion.current === ledgerVersion) return;
    seenVersion.current = ledgerVersion;
    if (!moving) return;
    sheen.value = -0.5;
    sheen.value = withTiming(1.2, { duration: TIDE.sheen, easing: EASE_OUT });
  }, [ledgerVersion, moving, sheen]);

  const frontStyle = useAnimatedStyle(() => ({ transform: [{ translateY: level.value }, { translateX: -front.value * width }] }));
  // The back wave drifts the other way, a little higher than the front one.
  const backStyle = useAnimatedStyle(() => ({ transform: [{ translateY: level.value - 6 }, { translateX: (back.value - 1) * width }] }));
  const sheenStyle = useAnimatedStyle(() => ({ transform: [{ translateX: sheen.value * width }, { skewX: '-18deg' }] }));

  const onLayout = (event: LayoutChangeEvent) => {
    const { width: w, height: h } = event.nativeEvent.layout;
    const next = { width: Math.round(w), height: Math.round(h) };
    if (next.width !== size?.width || next.height !== size?.height) setSize(next);
  };

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.bottom }]}
      onLayout={onLayout}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="home-tide"
    >
      {shapes !== null ? (
        <>
          <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.top} />
                <Stop offset="1" stopColor={colors.bottom} />
              </LinearGradient>
            </Defs>
            <Rect x={0} y={0} width={width} height={height} fill={`url(#${gradientId})`} />
            {shapes.motif.lines.map((d) => (
              <Path key={d} d={d} fill="none" stroke={colors.motif} strokeOpacity={colors.motifOpacity} strokeWidth={1.2} strokeDasharray={shapes.motif.dash} strokeLinecap="round" />
            ))}
            {shapes.motif.circles.map((c) => (
              <Circle
                key={`${c.cx}-${c.cy}-${c.r}`}
                cx={c.cx}
                cy={c.cy}
                r={c.r}
                fill={shapes.motif.filled ? colors.motif : 'none'}
                fillOpacity={shapes.motif.filled ? colors.motifOpacity : 0}
                stroke={shapes.motif.filled ? 'none' : colors.motif}
                strokeOpacity={colors.motifOpacity}
                strokeWidth={1}
              />
            ))}
          </Svg>
          <Animated.View style={[styles.wave, { width: width * 2, height }, backStyle]} renderToHardwareTextureAndroid shouldRasterizeIOS>
            <Svg width={width * 2} height={height}>
              <Path d={shapes.back} fill={colors.wave} fillOpacity={colors.waveBackOpacity} />
            </Svg>
          </Animated.View>
          <Animated.View style={[styles.wave, { width: width * 2, height }, frontStyle]} renderToHardwareTextureAndroid shouldRasterizeIOS>
            <Svg width={width * 2} height={height}>
              <Path d={shapes.front} fill={colors.wave} fillOpacity={colors.waveFrontOpacity} />
            </Svg>
          </Animated.View>
          <Animated.View style={[styles.sheen, { width: width * 0.35, height }, sheenStyle]}>
            <Svg width={width * 0.35} height={height}>
              <Defs>
                <LinearGradient id={`${gradientId}s`} x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor={colors.wave} stopOpacity={0} />
                  <Stop offset="0.5" stopColor={colors.wave} stopOpacity={0.12} />
                  <Stop offset="1" stopColor={colors.wave} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={width * 0.35} height={height} fill={`url(#${gradientId}s)`} />
            </Svg>
          </Animated.View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wave: { position: 'absolute', left: 0, top: 0 },
  sheen: { position: 'absolute', left: 0, top: 0 },
});
