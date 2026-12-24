import { useEffect, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions } from 'react-native';

/**
 * How much of the bottom of the window the keyboard covers on iOS, for pop-ups drawn over the whole
 * window; 0 while it is closed. Always 0 on Android.
 */
export function useKeyboardOverlap(): number {
  const { height } = useWindowDimensions();
  const [top, setTop] = useState<number | null>(() => (Platform.OS === 'ios' ? (Keyboard.metrics()?.screenY ?? null) : null));

  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    // Also sent when the keyboard changes height, for example with the suggestion bar.
    const changed = Keyboard.addListener('keyboardWillChangeFrame', (event) => setTop(event.endCoordinates.screenY));
    const hidden = Keyboard.addListener('keyboardWillHide', () => setTop(null));
    return () => {
      changed.remove();
      hidden.remove();
    };
  }, []);

  return top === null ? 0 : Math.max(0, Math.round(height - top));
}
