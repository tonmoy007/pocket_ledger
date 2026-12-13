import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, useTheme } from 'react-native-paper';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { ActionGate, announcementFor, hapticFor, type ActionKind, type ActionStatus } from '@/components/action/action-state';
import { playActionHaptic } from '@/components/action/action-haptics';
import { useTranslation } from '@/localization/i18n';
import { EASE_OUT } from '@/theme/easing';
import { ACTION, DURATION, PRESS_SCALE } from '@/theme/motion';
import type { AppTheme } from '@/theme/theme';

export type { ActionKind, ActionStatus } from '@/components/action/action-state';

export interface ActionButtonProps {
  /** The idle label, such as "Save". */
  readonly label: string;
  /** While the work runs, such as "Saving…" or "Encrypting… 64%". Shown after 300 ms (D-185). */
  readonly busyLabel: string;
  /** After it worked, for buttons that stay on screen: "Saved", "Backup ready". */
  readonly doneLabel?: string;
  /** After it failed: "Couldn't save · Try again", or on a narrow button just "Try again" (the default). */
  readonly failedLabel?: string;
  /** What did not change, said to screen readers with the failure. The screen shows it under the button. */
  readonly reason?: string;
  readonly status: ActionStatus;
  readonly kind: ActionKind;
  /** 0 to 1 when the job knows how far it is: the spinner's ring fills up. */
  readonly progress?: number | null;
  readonly icon?: string;
  readonly mode?: 'contained' | 'outlined' | 'text' | 'contained-tonal';
  /** Error colours, for Delete, Remove and Replace. */
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  /** Overrides for a button on a tinted card (theme tokens only, like Paper's `buttonColor` and `textColor`). */
  readonly buttonColor?: string;
  readonly textColor?: string;
  readonly onPress: () => void;
  readonly style?: StyleProp<ViewStyle>;
  readonly contentStyle?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

const SPINNER = 18;
const RING = 2 * Math.PI * 9;

/**
 * The button for every action that saves, removes, backs up or imports (docs/ui-rules.md §8).
 * Idle, busy (a spinner at the right edge, label centred), done and failed, with no width change:
 * every label is measured in one hidden column, so the button is as wide as its longest label.
 * Colour changes are layers fading in, labels slide 6 px, the spinner turns: only transform and
 * opacity move. Respects reduced motion, plays one haptic per result and tells screen readers.
 */
export function ActionButton(props: ActionButtonProps) {
  const { label, busyLabel, doneLabel, reason, status, kind, progress = null, icon, mode = 'contained', danger = false, disabled = false, compact = false, buttonColor, textColor, onPress, style, contentStyle, testID } = props;
  const { t } = useTranslation();
  const theme = useTheme<AppTheme>();
  const colors = theme.colors;
  const reduceMotion = useReducedMotion();
  const failedLabel = props.failedLabel ?? t('common.retry');
  const done = doneLabel ?? label;

  const [view, setView] = useState<ActionStatus>('idle');
  const gate = useRef<ActionGate | null>(null);
  if (gate.current === null) gate.current = new ActionGate(setView);
  useEffect(() => {
    gate.current?.set(status);
  }, [status]);
  useEffect(() => () => gate.current?.dispose(), []);

  const latest = useRef({ kind, busyLabel, done, failedLabel, reason });
  useEffect(() => {
    latest.current = { kind, busyLabel, done, failedLabel, reason };
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const now = latest.current;
    playActionHaptic(hapticFor(now.kind, view));
    const spoken = announcementFor(now.kind, view, { busy: now.busyLabel, done: now.done, failed: now.failedLabel, reason: now.reason });
    if (spoken !== null) AccessibilityInfo.announceForAccessibility(spoken);
  }, [view]);

  const filled = mode === 'contained';
  const tonal = mode === 'contained-tonal';
  const fg = textColor ?? (filled ? (danger ? colors.onError : colors.onPrimary) : tonal ? colors.onSecondaryContainer : danger ? colors.error : colors.primary);
  const background = buttonColor ?? (filled ? (danger ? colors.error : colors.primary) : tonal ? colors.secondaryContainer : 'transparent');
  const border = mode === 'outlined' ? (danger ? colors.error : colors.outline) : 'transparent';

  // Press: 100 ms to 0.96 and back.
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const pressTo = (value: number) => scale.set(reduceMotion ? 1 : withTiming(value, { duration: DURATION.press, easing: EASE_OUT }));

  // Failure: one 4 px nudge.
  const nudge = useSharedValue(0);
  const nudgeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: nudge.get() }] }));

  // One value per label layer, 0 (hidden) to 1 (shown).
  const idleOn = useSharedValue(1);
  const busyOn = useSharedValue(0);
  const doneOn = useSharedValue(0);
  const failedOn = useSharedValue(0);
  const spin = useSharedValue(0);
  useEffect(() => {
    const to = (on: boolean) => (reduceMotion ? (on ? 1 : 0) : withTiming(on ? 1 : 0, { duration: DURATION.digit, easing: EASE_OUT }));
    idleOn.set(to(view === 'idle'));
    busyOn.set(to(view === 'busy'));
    doneOn.set(to(view === 'done'));
    failedOn.set(to(view === 'failed'));
    if (view === 'busy') {
      spin.set(0);
      spin.set(withRepeat(withTiming(360, { duration: reduceMotion ? ACTION.spinReduced : ACTION.spin, easing: Easing.linear }), -1));
    } else {
      cancelAnimation(spin);
    }
    if (view === 'failed' && !reduceMotion) {
      const step = ACTION.nudge / 3;
      nudge.set(withSequence(withTiming(-ACTION.nudgePx, { duration: step }), withTiming(ACTION.nudgePx, { duration: step }), withTiming(0, { duration: step, easing: EASE_OUT })));
    }
  }, [view, reduceMotion, idleOn, busyOn, doneOn, failedOn, spin, nudge]);

  // The old label leaves upwards, the new one comes up from 6 px below.
  const idleStyle = useAnimatedStyle(() => ({ opacity: idleOn.get(), transform: [{ translateY: (1 - idleOn.get()) * -6 }] }));
  const busyStyle = useAnimatedStyle(() => ({ opacity: busyOn.get(), transform: [{ translateY: (1 - busyOn.get()) * 6 }] }));
  const doneStyle = useAnimatedStyle(() => ({ opacity: doneOn.get(), transform: [{ translateY: (1 - doneOn.get()) * 6 }, { scale: 0.9 + 0.1 * doneOn.get() }] }));
  const failedStyle = useAnimatedStyle(() => ({ opacity: failedOn.get(), transform: [{ translateY: (1 - failedOn.get()) * 6 }] }));
  const doneFill = useAnimatedStyle(() => ({ opacity: doneOn.get() }));
  const failedFill = useAnimatedStyle(() => ({ opacity: failedOn.get() }));
  const spinnerStyle = useAnimatedStyle(() => ({ opacity: busyOn.get(), transform: [{ rotate: `${spin.get()}deg` }] }));

  const font = theme.fonts.labelLarge;
  const textStyle = [styles.text, { fontFamily: font.fontFamily, fontSize: font.fontSize, lineHeight: font.lineHeight, letterSpacing: font.letterSpacing, fontWeight: font.fontWeight }];
  const current = view === 'busy' ? busyLabel : view === 'done' ? done : view === 'failed' ? failedLabel : label;
  const known = progress !== null && progress !== undefined;
  const arc = known ? Math.max(0.04, Math.min(1, progress)) * RING : RING * 0.27;

  return (
    <Animated.View style={[style, nudgeStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={current}
        accessibilityState={{ busy: view === 'busy', disabled }}
        disabled={disabled}
        testID={testID}
        onPressIn={() => pressTo(PRESS_SCALE)}
        onPressOut={() => pressTo(1)}
        onPress={() => {
          // Busy ignores taps; a saved form stays "Saved" until something changes. A finished job can run again.
          if (status === 'busy' || view === 'busy' || (view === 'done' && kind === 'stay')) return;
          onPress();
        }}>
        <Animated.View
          style={[
            styles.body,
            compact ? styles.compact : null,
            { backgroundColor: background, borderColor: border, borderRadius: 5 * theme.roundness, opacity: disabled ? 0.38 : 1 },
            contentStyle,
            pressStyle,
          ]}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: danger ? colors.errorContainer : colors.primaryContainer }, doneFill]} />
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.errorContainer }, failedFill]} />
          <View>
            {/* Sizer: every label in one column, one line high, so the widest sets the width. */}
            <View style={styles.sizer} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              {[label, busyLabel, done, failedLabel].map((text, index) => (
                <View key={index} style={styles.row}>
                  {index !== 1 ? <View style={styles.icon} /> : null}
                  <Text style={textStyle}>{text}</Text>
                </View>
              ))}
            </View>
            <Layer style={idleStyle}>
              {icon !== undefined ? <Icon source={icon} size={18} color={fg} /> : null}
              <Text style={[textStyle, { color: fg }]} numberOfLines={1}>
                {label}
              </Text>
            </Layer>
            <Layer style={busyStyle}>
              <Text style={[textStyle, styles.tabular, { color: fg }]} numberOfLines={1}>
                {busyLabel}
              </Text>
            </Layer>
            <Layer style={doneStyle}>
              <Icon source="check" size={18} color={danger ? colors.onErrorContainer : colors.onPrimaryContainer} />
              <Text style={[textStyle, { color: danger ? colors.onErrorContainer : colors.onPrimaryContainer }]} numberOfLines={1}>
                {done}
              </Text>
            </Layer>
            <Layer style={failedStyle}>
              <Icon source="alert-circle-outline" size={18} color={colors.onErrorContainer} />
              <Text style={[textStyle, { color: colors.onErrorContainer }]} numberOfLines={1}>
                {failedLabel}
              </Text>
            </Layer>
          </View>
          <Animated.View pointerEvents="none" style={[styles.spinner, spinnerStyle]}>
            <Svg width={SPINNER} height={SPINNER} viewBox="0 0 24 24">
              <Circle cx={12} cy={12} r={9} stroke={fg} strokeOpacity={0.28} strokeWidth={2.6} fill="none" />
              <Circle cx={12} cy={12} r={9} stroke={fg} strokeWidth={2.6} strokeLinecap="round" strokeDasharray={`${arc} ${RING}`} fill="none" transform="rotate(-90 12 12)" />
            </Svg>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

function Layer({ style, children }: { style: ComponentProps<typeof Animated.View>['style']; children: ReactNode }) {
  return (
    <Animated.View pointerEvents="none" style={[styles.layer, style]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  body: {
    minHeight: 40,
    paddingHorizontal: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  compact: {
    paddingHorizontal: 36,
  },
  sizer: {
    opacity: 0,
    height: 20,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  icon: {
    width: 18,
  },
  layer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    textAlign: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  spinner: {
    position: 'absolute',
    right: 14,
    top: '50%',
    marginTop: -SPINNER / 2,
    width: SPINNER,
    height: SPINNER,
  },
});
