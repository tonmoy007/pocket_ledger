import { usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';

/**
 * A sideways swipe over the period and its figures moves one period (D-246): to the left the next
 * one, to the right the one before. A mostly vertical drag still scrolls, and the arrows do the same.
 */
export function usePeriodSwipe(onPrevious: () => void, onNext: (() => void) | null) {
  const move = (toNext: boolean) => {
    if (toNext) onNext?.();
    else onPrevious();
  };
  return usePanGesture({
    activeOffsetX: [-40, 40],
    failOffsetY: [-20, 20],
    onActivate: (event) => {
      'worklet';
      scheduleOnRN(move, event.translationX < 0);
    },
  });
}
