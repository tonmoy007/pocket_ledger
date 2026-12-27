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
  /** The receipt, when it has lines to match to items. */
  readonly matchReceiptId: string | null;
}

/** The entry a scan will be attached to instead of becoming a new expense (D-94). */
export interface AttachTarget {
  readonly transactionId: string;
  /** The entry's `updated_at` when the scan started; the attach is refused if it changed. */
  readonly expectedUpdatedAt: string;
  /** What the chip shows: shop, description or category. */
  readonly title: string;
  readonly amountMinor: number;
  readonly transactionDate: string;
  readonly merchant: string | null;
  /** What the entry's live receipts already cover; 0 for its first receipt. */
  readonly coveredMinor: number;
  readonly receiptCount: number;
  /** A scanned entry keeps its amount and date (D-98): "Which is right?" asks only about the shop. */
  readonly locked: boolean;
}

/** A receipt just attached, until a screen has offered Undo for it. */
export interface AttachedReceipt {
  readonly transactionId: string;
  readonly title: string;
  readonly undoGroupId: string;
}

export interface PendingSplit {
  readonly receiptId: string;
  readonly entryId: string;
}

interface ReceiptScanState {
  /** Changes on every new scan and on reset, so a late result of an abandoned scan is ignored. */
  readonly session: number;
  readonly phase: ScanPhase;
  readonly photoCount: number;
  /** The photos being read, for the run journal's resume card (D-135); empty when not known. */
  readonly photos: readonly string[];
  readonly outcome: ScanOutcome | null;
  /** Set when a receipt is saved, until a screen has shown the result. */
  readonly justSaved: SavedReceipt | null;
  /** Set while a scan started from an entry ("Add the receipt"); kept through the scan. */
  readonly target: AttachTarget | null;
  readonly justAttached: AttachedReceipt | null;
  /** Set when the user chose "Split into N" before saving (D-109): the split screen opens next. */
  readonly pendingSplit: PendingSplit | null;
  /** Set when the user chose to photograph the receipt again from the review. */
  readonly retaking: boolean;
  /** Ends the scan under review but keeps the entry it was for, so the camera can open again. */
  retake(): void;
  /** Reads and clears `retaking`. */
  consumeRetake(): boolean;
  setPendingSplit(split: PendingSplit | null): void;
  /** Reads and clears `pendingSplit`. */
  consumePendingSplit(): PendingSplit | null;
  /** Names the entry the next scan attaches to; null for a new expense. Call before `begin`. */
  setTarget(target: AttachTarget | null): void;
  /** Ends the scan after a successful attach. */
  finishAttached(attached: AttachedReceipt | null): void;
  /** Reads and clears `justAttached`. */
  consumeAttached(): AttachedReceipt | null;
  /** Starts a scan and returns its session number. */
  begin(photoCount: number, photos?: readonly string[]): number;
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
  photos: [],
  outcome: null,
  justSaved: null,
  target: null,
  justAttached: null,
  pendingSplit: null,
  retaking: false,
  retake: () => set({ session: get().session + 1, phase: 'idle', photoCount: 0, photos: [], outcome: null, retaking: true }),
  consumeRetake: () => {
    const { retaking } = get();
    if (retaking) set({ retaking: false });
    return retaking;
  },
  setPendingSplit: (pendingSplit) => set({ pendingSplit }),
  consumePendingSplit: () => {
    const split = get().pendingSplit;
    if (split) set({ pendingSplit: null });
    return split;
  },
  setTarget: (target) => set({ target }),
  finishAttached: (attached) =>
    set({ session: get().session + 1, phase: 'idle', photoCount: 0, photos: [], outcome: null, target: null, justAttached: attached }),
  consumeAttached: () => {
    const attached = get().justAttached;
    if (attached) set({ justAttached: null });
    return attached;
  },
  begin: (photoCount, photos = []) => {
    const session = get().session + 1;
    set({ session, phase: 'processing', photoCount, photos, outcome: null });
    return session;
  },
  complete: (session, outcome) => {
    if (get().session !== session || get().phase !== 'processing') return false;
    set({ phase: 'review', outcome });
    return true;
  },
  reset: () => set({ session: get().session + 1, phase: 'idle', photoCount: 0, photos: [], outcome: null, target: null }),
  finishSaved: (saved) => set({ session: get().session + 1, phase: 'idle', photoCount: 0, photos: [], outcome: null, target: null, justSaved: saved }),
  consumeSaved: () => {
    const saved = get().justSaved;
    if (saved) set({ justSaved: null });
    return saved;
  },
}));
