import { sharePercent } from '@/domain/dashboard/dashboard';

/** The bar turns amber, then red, as spending nears this month's income (owner, D-200). */
export const BAR_WARNING_PERCENT = 70;
export const BAR_DANGER_PERCENT = 90;
const MAX_SHOWN_PERCENT = 999;

export type BarTone = 'success' | 'warning' | 'danger' | 'empty';

export interface IncomeBar {
  /** Whole percent of this month's income already spent; null when no income is recorded. */
  readonly percent: number | null;
  /** How much of the bar is filled, 0 to 100. */
  readonly fill: number;
  readonly tone: BarTone;
}

/** This month's expense against this month's income. Without income the bar is there, but empty. */
export function incomeBar(expenseMinor: number, incomeMinor: number): IncomeBar {
  if (incomeMinor <= 0) return { percent: null, fill: 0, tone: 'empty' };
  const percent = Math.min(MAX_SHOWN_PERCENT, sharePercent(Math.max(0, expenseMinor), incomeMinor));
  const tone = percent >= BAR_DANGER_PERCENT ? 'danger' : percent >= BAR_WARNING_PERCENT ? 'warning' : 'success';
  return { percent, fill: Math.min(100, percent), tone };
}
