import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

export type Loaded<T> = { readonly status: 'loading' } | { readonly status: 'error' } | { readonly status: 'ready'; readonly value: T };

/**
 * Loads a screen's data when it gains focus, and again on `reload()`. A slower, older request never
 * overwrites a newer one. The screen keeps showing the last value while it reloads.
 */
export function useLoaded<T>(load: () => Promise<T>): { readonly state: Loaded<T>; readonly reload: () => void } {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' });
  const request = useRef(0);
  const reload = useCallback(() => {
    const token = ++request.current;
    load().then(
      (value) => {
        if (token === request.current) setState({ status: 'ready', value });
      },
      () => {
        if (token === request.current) setState((current) => (current.status === 'ready' ? current : { status: 'error' }));
      },
    );
  }, [load]);
  useFocusEffect(reload);
  return { state, reload };
}
