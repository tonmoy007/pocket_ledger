import { create } from 'zustand';

import type { ReportPeriod } from '@/domain/report/report';

interface ReportsViewState {
  /** Asked for by another screen: the items of a running week or month. Reports takes it when shown. */
  readonly itemsOf: ReportPeriod | null;
  askForItems(period: ReportPeriod): void;
  taken(): void;
}

export const useReportsViewStore = create<ReportsViewState>()((set) => ({
  itemsOf: null,
  askForItems: (period) => set({ itemsOf: period }),
  taken: () => set({ itemsOf: null }),
}));
