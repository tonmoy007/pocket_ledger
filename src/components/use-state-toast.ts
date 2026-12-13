import { useEffect, useRef } from 'react';

import { useToastStore, type ToastInput } from '@/stores/toast-store';

/** A toast that a screen's state asks for: shown when `key` changes to a new value, gone when `key` is null. */
export type StateToast = ToastInput & { readonly key: string | number };

/**
 * Shows the screen's toast through the one app Toaster (D-191) instead of a Paper Snackbar of its
 * own. `onDismiss` runs once the toast has gone: timed out, replaced by another, or closed by its
 * action, so the screen can clear the state that asked for it.
 */
export function useStateToast(toast: StateToast | null, onDismiss: () => void): void {
  const shown = useRef<number | null>(null);
  const latest = useRef({ toast, onDismiss });
  useEffect(() => {
    latest.current = { toast, onDismiss };
  });
  const key = toast?.key ?? null;

  useEffect(() => {
    const store = useToastStore.getState();
    const next = latest.current.toast;
    if (key === null || next === null) {
      if (shown.current !== null) store.hide(shown.current);
      shown.current = null;
      return;
    }
    const { key: _key, ...input } = next;
    void _key;
    // Forget the old toast first: showing the new one replaces it, and that is not a dismissal
    // the screen should hear about (it would clear the state that asked for the new one).
    shown.current = null;
    shown.current = store.show(input);
  }, [key]);

  useEffect(
    () =>
      useToastStore.subscribe((state) => {
        if (shown.current !== null && state.current?.id !== shown.current) {
          shown.current = null;
          latest.current.onDismiss();
        }
      }),
    [],
  );

  // A screen that closes takes its toast with it only if the toast is still its own.
  useEffect(
    () => () => {
      if (shown.current !== null) useToastStore.getState().hide(shown.current);
    },
    [],
  );
}
