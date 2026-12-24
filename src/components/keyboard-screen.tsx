import { useEffect, useRef, useState, type ComponentProps, type ComponentRef } from 'react';
import { Keyboard, Platform, View } from 'react-native';

/**
 * How far the keyboard overlaps a view whose bottom edge sits at `viewBottom` (window
 * coordinates); 0 when it does not. `keyboardTop` is the keyboard's top edge.
 */
export function keyboardOverlap(viewBottom: number, keyboardTop: number): number {
  return Math.max(0, Math.round(viewBottom - keyboardTop));
}

/**
 * The padding that puts a footer just above the keyboard. A footer already keeps `footerInset`
 * free for the home indicator; the keyboard covers that strip, so it is not added twice.
 */
export function keyboardPadding(overlap: number, footerInset: number): number {
  return Math.max(0, overlap - footerInset);
}

interface KeyboardScreenProps extends ComponentProps<typeof View> {
  /** Bottom safe area the screen's footer already adds to its own padding. Used on iOS. */
  readonly footerInset?: number;
  /** Leaves Android as it is, for screens without a footer. */
  readonly iosOnly?: boolean;
}

/**
 * Root view for a screen with a footer (Save, Done) below a scroll view.
 *
 * Android 15+ draws apps edge to edge, so the window no longer shrinks when the keyboard
 * opens, and iOS never shrinks it. Without this the keyboard covers the footer and the
 * first tap on Save only closes the keyboard. The view is padded by exactly the part the
 * keyboard covers, so the footer sits just above it.
 */
export function KeyboardScreen({ style, footerInset = 0, iosOnly = false, ...rest }: KeyboardScreenProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [padding, setPadding] = useState(0);

  useEffect(() => {
    if (iosOnly && Platform.OS !== 'ios') return undefined;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const shown = Keyboard.addListener(showEvent, (event) => {
      const keyboardTop = event.endCoordinates.screenY;
      ref.current?.measureInWindow((_x: number, y: number, _width: number, height: number) => {
        // Padding is inside the view, so its outer frame (and bottom edge) does not move.
        setPadding(keyboardOverlap(y + height, keyboardTop));
      });
    });
    const hidden = Keyboard.addListener(hideEvent, () => setPadding(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [iosOnly]);

  const bottom = keyboardPadding(padding, Platform.OS === 'ios' ? footerInset : 0);
  return <View ref={ref} style={[style, bottom > 0 ? { paddingBottom: bottom } : null]} {...rest} />;
}
