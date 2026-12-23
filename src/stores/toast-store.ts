import { create } from 'zustand';

/** A short message at the bottom of the screen, with at most one action (usually Undo). */
export interface Toast {
  readonly id: number;
  readonly message: string;
  readonly tone: 'neutral' | 'income' | 'expense' | 'error';
  readonly action?: { readonly label: string; readonly onPress: () => void; readonly testID?: string };
  /** A second, quieter way on, such as "Open" next to Undo after a receipt is attached. */
  readonly link?: { readonly label: string; readonly onPress: () => void; readonly testID?: string };
  /** Stable id for tests (Maestro finds the toast by it); `toast` when not set. */
  readonly testID?: string;
  /** How long it stays, in ms. An Undo stays long enough to reach it on a busy day. */
  readonly duration: number;
}

export type ToastInput = Omit<Toast, 'id' | 'duration'> & { readonly duration?: number };

/** How long a toast stays when the caller does not say. */
export const TOAST_DURATION_MS = 4_000;
/** How long a toast with an action stays: the same 8 s as the other Undo snackbars. */
export const TOAST_ACTION_DURATION_MS = 8_000;

/**
 * How long a toast stays: its own duration, or longer when the phone's accessibility timeout
 * ("Time to take action" on Android) asks for more. Never shorter.
 */
export function toastTimeout(duration: number, recommended: number): number {
  return Number.isFinite(recommended) && recommended > duration ? recommended : duration;
}

interface ToastState {
  readonly current: Toast | null;
  /** Shows a toast, replacing the one showing. Returns its id. */
  show(toast: ToastInput): number;
  /** Hides the toast if it is still this one. */
  hide(id: number): void;
}

let nextId = 1;

export const useToastStore = create<ToastState>()((set) => ({
  current: null,
  show: (toast) => {
    const id = nextId++;
    const duration = toast.duration ?? (toast.action === undefined ? TOAST_DURATION_MS : TOAST_ACTION_DURATION_MS);
    set({ current: { ...toast, id, duration } });
    return id;
  },
  hide: (id) => set((state) => (state.current?.id === id ? { current: null } : state)),
}));
