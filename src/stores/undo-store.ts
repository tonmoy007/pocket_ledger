import { create } from 'zustand';

import type { TransactionType } from '@/domain/transaction/transaction';

/** What a grouped receipt action did, for its snackbar (D-97). */
export type ReceiptUndoAction = 'attached' | 'linked' | 'removed' | 'joined';

/** An edit or delete that was saved and can still be undone from the snackbar. */
export interface PendingUndo {
  /**
   * Action log id, passed to `TransactionService.undo`; for `receipts`, the group id passed to
   * `ReceiptLinkService.undo`.
   */
  readonly undoId: string;
  readonly kind: 'updated' | 'deleted' | 'receipts';
  /** Set for `receipts`. */
  readonly receiptAction?: ReceiptUndoAction;
  readonly type: TransactionType;
  readonly transactionId: string;
}

interface UndoState {
  readonly pending: PendingUndo | null;
  /** Counts saved undos, so every screen that shows the entry can reload (see `useUndone`). */
  readonly undone: number;
  /** Called after an undo is saved. */
  markUndone(): void;
  /** Called only after the change is saved: the snackbar never offers to undo something unsaved. */
  offer(pending: PendingUndo): void;
  /** Clears the offer, if it is still this one. */
  clear(undoId: string): void;
  /** Drops any offer, for example after a restore replaced the ledger it pointed at. */
  reset(): void;
}

export const useUndoStore = create<UndoState>()((set) => ({
  pending: null,
  undone: 0,
  markUndone: () => set((state) => ({ undone: state.undone + 1 })),
  offer: (pending) => set({ pending }),
  reset: () => set({ pending: null }),
  clear: (undoId) => set((state) => (state.pending?.undoId === undoId ? { pending: null } : state)),
}));
