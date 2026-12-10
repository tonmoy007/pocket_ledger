import { create } from 'zustand';

import type { ScanOutcome } from '@/services/receipt-scanner';

/**
 * `idle`: nothing in progress. `processing`: photos are being read.
 * `review`: a candidate is waiting for the user. Nothing here is persisted.
 */
export type ScanPhase = 'idle' | 'processing' | 'review';

/** The receipt just saved, until a screen has offered Undo for it. */
export interface SavedReceipt {
  readonly transactionId: string;
  readonly totalMinor: number;
  /** The expense's `updated_at` right after saving; an immediate delete must present it. */
  readonly savedAt: string;
}

interface ReceiptScanState {
  /** Changes on every new scan and on reset, so a late result of an abandoned scan is ignored. */
  readonly session: number;
  readonly phase: ScanPhase;
  readonly photoCount: number;
  readonly outcome: ScanOutcome | null;
  /** Set when a receipt is saved, until a screen has shown the result. */
  readonly justSaved: SavedReceipt | null;
  /** Starts a scan and returns its session number. */
  begin(photoCount: number): number;
  /** Stores the result. Returns false when that scan was abandoned in the meantime. */
  complete(session: number, outcome: ScanOutcome): boolean;
  reset(): void;
  /** Ends the scan after a successful save. */
  finishSaved(saved: SavedReceipt | null): void;
  /** Reads and clears `justSaved`. */
  consumeSaved(): SavedReceipt | null;
}

export const useReceiptScanStore = create<ReceiptScanState>()((set, get) => ({
  session: 0,
  phase: 'idle',
  photoCount: 0,
  outcome: null,
  justSaved: null,
  begin: (photoCount) => {
    const session = get().session + 1;
    set({ session, phase: 'processing', photoCount, outcome: null });
    return session;
  },
  complete: (session, outcome) => {
    if (get().session !== session || get().phase !== 'processing') return false;
    set({ phase: 'review', outcome });
    return true;
  },
  reset: () => set({ session: get().session + 1, phase: 'idle', photoCount: 0, outcome: null }),
  finishSaved: (saved) => set({ session: get().session + 1, phase: 'idle', photoCount: 0, outcome: null, justSaved: saved }),
  consumeSaved: () => {
    const saved = get().justSaved;
    if (saved) set({ justSaved: null });
    return saved;
  },
}));
