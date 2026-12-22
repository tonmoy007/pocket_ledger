import { create } from 'zustand';

import type { TransactionType } from '@/domain/transaction/transaction';

/** Which capture surface is open: the Capture sheet from the + button, or the quick-add keypad. */
export type CaptureView =
  | { readonly kind: 'closed' }
  | { readonly kind: 'capture' }
  | { readonly kind: 'quick-add'; readonly type: TransactionType; readonly presetId?: string };

interface CaptureState {
  readonly view: CaptureView;
  /** Bumped after the quick-add keypad saves or undoes an entry, so screens under it reload. */
  readonly ledgerVersion: number;
  ledgerChanged(): void;
  openCapture(): void;
  openQuickAdd(type?: TransactionType): void;
  openQuickAddPreset(presetId: string, type: TransactionType): void;
  close(): void;
}

export const useCaptureStore = create<CaptureState>()((set) => ({
  view: { kind: 'closed' },
  ledgerVersion: 0,
  ledgerChanged: () => set((state) => ({ ledgerVersion: state.ledgerVersion + 1 })),
  openCapture: () => set({ view: { kind: 'capture' } }),
  openQuickAdd: (type = 'expense') => set({ view: { kind: 'quick-add', type } }),
  openQuickAddPreset: (presetId, type) => set({ view: { kind: 'quick-add', type, presetId } }),
  close: () => set({ view: { kind: 'closed' } }),
}));
