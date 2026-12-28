import { useEffect } from 'react';
import { create } from 'zustand';

interface ShoppingState {
  /** Counts changes made away from the screen showing them, such as Undo in a toast, so it reloads. */
  readonly revision: number;
  changed(): void;
  /** Where the user is shopping now, for the reminders on the list. Forgotten when shopping ends. */
  readonly shopKey: string | null;
  setShop(key: string | null): void;
}

export const useShoppingStore = create<ShoppingState>()((set) => ({
  revision: 0,
  changed: () => set((state) => ({ revision: state.revision + 1 })),
  shopKey: null,
  setShop: (shopKey) => set({ shopKey }),
}));

/**
 * Reloads a screen after such a change. A subscription, not a value read inside `load`: the React
 * Compiler drops a dependency that the callback does not use, and the screen would stay as it was.
 */
export function useReloadOnShoppingChange(reload: () => void): void {
  useEffect(() => useShoppingStore.subscribe(() => reload()), [reload]);
}
