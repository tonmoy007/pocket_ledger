import { create } from 'zustand';

/** The last start-up queue run on this launch (D-133), for Settings and the resume card. */
export interface StartupSummary {
  readonly ms: number;
  readonly overBudget: boolean;
  readonly interrupted: number;
  readonly ran: readonly string[];
  readonly deferred: readonly string[];
}

interface StartupState {
  readonly summary: StartupSummary | null;
  setSummary(summary: StartupSummary): void;
}

export const useStartupStore = create<StartupState>()((set) => ({
  summary: null,
  setSummary: (summary) => set({ summary }),
}));
