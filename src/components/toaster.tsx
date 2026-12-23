import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { Button, Icon, Portal, Text, useTheme } from 'react-native-paper';
import { FadeOut, ReduceMotion, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import { toastTimeout, useToastStore, type Toast } from '@/stores/toast-store';
import { EASE_OUT } from '@/theme/easing';
import { DURATION } from '@/theme/motion';
import { inverseAccents, type AppTheme } from '@/theme/theme';

/**
 * The app's toast (docs/ui-rules.md): a flat pill that slides up without bounce, says what
 * happened and offers one action. Mounted once; shown with `useToastStore.getState().show`.
 * Replaces itself instead of stacking. Announced to screen readers.
 */
export function Toaster({ bottomOffset = 0 }: { bottomOffset?: number }) {
  const toast = useToastStore((state) => state.current);
  const hide = useToastStore((state) => state.hide);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (toast === null) return undefined;
    AccessibilityInfo.announceForAccessibility(toast.message);
    // Honour Android's "Time to take action" setting: a toast never closes sooner than the
    // person asked for. Elsewhere the call returns the duration unchanged.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    void AccessibilityInfo.getRecommendedTimeoutMillis(toast.duration)
      .catch(() => toast.duration)
      .then((recommended) => {
        if (!cancelled) timer = setTimeout(() => hide(toast.id), toastTimeout(toast.duration, recommended));
      });
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [toast, hide]);

  if (toast === null) return null;
  return (
    <Portal>
      <View pointerEvents="box-none" style={[styles.host, { bottom: insets.bottom + 16 + bottomOffset }]}>
        <ToastPill key={toast.id} toast={toast} onDone={() => hide(toast.id)} />
      </View>
    </Portal>
  );
}

function ToastPill({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const theme = useTheme<AppTheme>();
  const colors = theme.colors;
  const accents = inverseAccents(theme);
  const icon = { neutral: 'check-circle-outline', income: 'arrow-down-circle-outline', expense: 'arrow-up-circle-outline', error: 'alert-circle-outline' }[toast.tone];
  const accent = { neutral: colors.inversePrimary, income: accents.income, expense: accents.expense, error: accents.error }[toast.tone];
  return (
    <MotionView
      entering={SlideInDown.duration(DURATION.sheet).easing(EASE_OUT).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(DURATION.filter).reduceMotion(ReduceMotion.System)}
      style={[styles.pill, { backgroundColor: colors.inverseSurface, borderColor: colors.outline }]}
      accessibilityLiveRegion="polite"
      testID={toast.testID ?? 'toast'}>
      <View style={[styles.dot, { backgroundColor: accent }]}>
        <Icon source={icon} size={16} color={colors.inverseSurface} />
      </View>
      <Text variant="bodyMedium" numberOfLines={2} style={[styles.message, { color: colors.inverseOnSurface }]} testID="toast-message">
        {toast.message}
      </Text>
      {toast.link !== undefined ? (
        <Button
          compact
          textColor={colors.inverseOnSurface}
          testID={toast.link.testID ?? 'toast-link'}
          onPress={() => {
            onDone();
            toast.link?.onPress();
          }}>
          {toast.link.label}
        </Button>
      ) : null}
      {toast.action !== undefined ? (
        <Button
          compact
          textColor={colors.inversePrimary}
          testID={toast.action.testID ?? 'toast-action'}
          onPress={() => {
            onDone();
            toast.action?.onPress();
          }}>
          {toast.action.label}
        </Button>
      ) : null}
    </MotionView>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    maxWidth: 560,
    width: '100%',
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 6,
  },
  dot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    flex: 1,
    fontVariant: ['tabular-nums'],
  },
});
