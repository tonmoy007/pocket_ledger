import * as Haptics from 'expo-haptics';
import { Gyroscope } from 'expo-sensors';
import { AccessibilityInfo } from 'react-native';

import { INITIAL_MOTION, addMotionSample, type MotionState } from '@/domain/receipt/live-capture';

/**
 * Small native touches for the camera: a light tick when a frame joins, a confirm when the
 * total is found, and the gyroscope for the steadiness gate. Each one is optional: if the
 * phone lacks the hardware or the call fails, scanning carries on without it.
 */

export function tick(): void {
  Haptics.selectionAsync().catch(() => undefined);
}

export function confirm(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

export function warn(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
}

const SAMPLE_MS = 50;

export interface MotionWatch {
  /** The latest state, updated about 20 times a second. */
  current(): MotionState;
  /** False when the phone has no gyroscope; callers then skip the steadiness gate. */
  readonly available: Promise<boolean>;
  stop(): void;
}

export function watchMotion(): MotionWatch {
  let state = INITIAL_MOTION;
  let subscription: { remove(): void } | null = null;
  let stopped = false;
  const available = Gyroscope.isAvailableAsync()
    .then((ok) => {
      if (!ok || stopped) return ok;
      Gyroscope.setUpdateInterval(SAMPLE_MS);
      subscription = Gyroscope.addListener((sample) => {
        state = addMotionSample(state, sample, Date.now());
      });
      return true;
    })
    .catch(() => false);
  return {
    current: () => state,
    available,
    stop() {
      stopped = true;
      subscription?.remove();
      subscription = null;
    },
  };
}

/** Spoken to screen readers at most this often, so TalkBack is not talking over every frame. */
const ANNOUNCE_GAP_MS = 3000;
let lastAnnounced = 0;

export function announce(message: string, force = false): void {
  const now = Date.now();
  if (!force && now - lastAnnounced < ANNOUNCE_GAP_MS) return;
  lastAnnounced = now;
  AccessibilityInfo.announceForAccessibility(message);
}
