import { useRouter } from 'expo-router';
import { Platform } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';

/**
 * iOS: a swipe to the right anywhere on Home opens Settings, which comes in from the left (see
 * `settingsOptions` in the root layout). Off on Android, where an edge swipe is the system's Back.
 * A mostly vertical drag still scrolls.
 */
export function useSettingsSwipe() {
  const router = useRouter();
  const open = () => router.navigate({ pathname: '/settings', params: { via: 'swipe' } });
  return usePanGesture({
    enabled: Platform.OS === 'ios',
    activeOffsetX: 40,
    failOffsetY: [-20, 20],
    onActivate: () => {
      'worklet';
      scheduleOnRN(open);
    },
  });
}
