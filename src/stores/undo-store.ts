import { create } from 'zustand';

import type { TransactionType } from '@/domain/transaction/transaction';

/** An edit or delete that was saved and can still be undone from the snackbar. */
export interface PendingUndo {
  /** Action log id, passed to `TransactionService.undo`. */
  readonly undoId: string;
  readonly kind: 'updated' | 'deleted';
  readonly type: TransactionType;
  readonly transactionId: string;
}

interface UndoState {
  readonly pending: PendingUndo | null;
  /** Called only after the change is saved: the snackbar never offers to undo something unsaved. */
  offer(pending: PendingUndo): void;
  /** Clears the offer, if it is still this one. */
  clear(undoId: string): void;
  /** Drops any offer, for example after a restore replaced the ledger it pointed at. */
  reset(): void;
}

export const useUndoStore = create<UndoState>()((set) => ({
  pending: null,
  offer: (pending) => set({ pending }),
  reset: () => set({ pending: null }),
  clear: (undoId) => set((state) => (state.pending?.undoId === undoId ? { pending: null } : state)),
}));
