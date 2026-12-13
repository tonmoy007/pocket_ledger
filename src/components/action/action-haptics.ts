import * as Haptics from 'expo-haptics';

import type { ActionHaptic } from './action-state';

/** Plays one action haptic (D-188). Optional: a phone without a motor, or a failed call, changes nothing. */
export function playActionHaptic(haptic: ActionHaptic | null): void {
  if (haptic === null) return;
  const done =
    haptic === 'success'
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : haptic === 'error'
        ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        : haptic === 'light'
          ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
          : Haptics.selectionAsync();
  done.catch(() => undefined);
}
