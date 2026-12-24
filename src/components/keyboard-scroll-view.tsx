import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, type ComponentProps, type ComponentRef } from 'react';
import { Keyboard, ScrollView, StyleSheet, TextInput, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { KeyboardScreen } from './keyboard-screen';
import { revealDelta } from './reveal-delta';

/** Room kept under the field for its hint and the button that saves it. */
const ROOM_BELOW = 112;
const ROOM_ABOVE = 16;

/**
 * A scroll view for a long screen with fields in the middle of it and no footer.
 *
 * Android 15+ draws apps edge to edge, so nothing moves a field out from under the keyboard.
 * This makes room for the keyboard, then scrolls the focused field into the part that is left.
 */
export function KeyboardScrollView({ style, onLayout, onScroll, ...rest }: ComponentProps<typeof ScrollView>) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  /** Top edge of the open keyboard in window coordinates; null while it is closed. */
  const keyboardTop = useRef<number | null>(null);

  const reveal = useCallback(() => {
    const view = scroll.current?.getNativeScrollRef();
    const field = TextInput.State.currentlyFocusedInput();
    if (!view || !field || keyboardTop.current === null) return;
    view.measureInWindow((_x: number, viewTop: number, _width: number, viewHeight: number) => {
      field.measureInWindow((_fx: number, top: number, _fw: number, height: number) => {
        const keyboard = keyboardTop.current;
        if (keyboard === null || height === 0) return;
        const delta = revealDelta(
          { top: top - ROOM_ABOVE, bottom: top + height + ROOM_BELOW },
          { top: viewTop, bottom: Math.min(viewTop + viewHeight, keyboard) },
        );
        if (delta !== 0) scroll.current?.scrollTo({ y: Math.max(0, offset.current + delta), animated: false });
      });
    });
  }, []);

  // Only while this screen is in front: a field on a screen above it must not move this one.
  useFocusEffect(
    useCallback(() => {
      const shown = Keyboard.addListener('keyboardDidShow', (event) => {
        keyboardTop.current = event.endCoordinates.screenY;
        reveal();
      });
      const hidden = Keyboard.addListener('keyboardDidHide', () => {
        keyboardTop.current = null;
      });
      return () => {
        shown.remove();
        hidden.remove();
        keyboardTop.current = null;
      };
    }, [reveal]),
  );

  return (
    <KeyboardScreen style={[styles.fill, style]}>
      <ScrollView
        ref={scroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
          offset.current = event.nativeEvent.contentOffset.y;
          onScroll?.(event);
        }}
        onLayout={(event: LayoutChangeEvent) => {
          // The keyboard's room has just been made: a field near the end can only now scroll far enough.
          reveal();
          onLayout?.(event);
        }}
        {...rest}
      />
    </KeyboardScreen>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
