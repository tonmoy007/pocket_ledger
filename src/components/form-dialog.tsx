import { useCallback, useEffect, useRef, type ComponentProps, type ComponentRef } from 'react';
import { Keyboard, Platform, ScrollView, TextInput, useWindowDimensions } from 'react-native';
import { Dialog } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { dialogRoom } from './form-dialog-layout';
import { revealDelta } from './reveal-delta';
import { useKeyboardOverlap } from './use-keyboard-overlap';

/**
 * A Paper dialog with text fields. On iOS it moves and shrinks to fit above the keyboard, so its
 * buttons stay in reach. While the keyboard is open, a tap outside closes the keyboard first and
 * keeps the dialog, so nothing typed is lost. Long content goes in `FormDialogScroll`.
 */
export function FormDialog({ onDismiss, style, ...rest }: ComponentProps<typeof Dialog>) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const overlap = useKeyboardOverlap();
  const room = dialogRoom({
    windowHeight: height,
    insetTop: insets.top,
    insetBottom: insets.bottom,
    overlap,
    verticalMargin: Platform.OS === 'android' ? 44 : 0,
  });
  return (
    <Dialog
      {...rest}
      style={[style, room]}
      onDismiss={() => {
        if (overlap > 0) Keyboard.dismiss();
        else onDismiss?.();
      }}
    />
  );
}

/** The scrolling part of a long `FormDialog`: keeps the focused field in view, and a drag closes the keyboard. */
export function FormDialogScroll({ onScroll, onLayout, ...rest }: ComponentProps<typeof ScrollView>) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);

  const reveal = useCallback(() => {
    const view = scroll.current?.getNativeScrollRef();
    const field = TextInput.State.currentlyFocusedInput();
    if (!view || !field) return;
    view.measureInWindow((_x: number, top: number, _width: number, height: number) => {
      field.measureInWindow((_fx: number, fieldTop: number, _fw: number, fieldHeight: number) => {
        if (fieldHeight === 0) return;
        const delta = revealDelta({ top: fieldTop - 8, bottom: fieldTop + fieldHeight + 8 }, { top, bottom: top + height });
        if (delta !== 0) scroll.current?.scrollTo({ y: Math.max(0, offset.current + delta), animated: false });
      });
    });
  }, []);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', reveal);
    return () => shown.remove();
  }, [reveal]);

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      scrollEventThrottle={16}
      {...rest}
      ref={scroll}
      onScroll={(event) => {
        offset.current = event.nativeEvent.contentOffset.y;
        onScroll?.(event);
      }}
      onLayout={(event) => {
        // The dialog has just made room for the keyboard: only now can the field be placed.
        reveal();
        onLayout?.(event);
      }}
    />
  );
}
