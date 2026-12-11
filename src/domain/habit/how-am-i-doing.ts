import { addDays, daysBetween, type LocalDate } from '@/domain/date/local-date';

/**
 * How am I doing (SRS §23.8), method version 1: five private signals computed on this phone, each a
 * trend over the last 8 weeks or 3 income cycles. No score, no grade, no comparison with other
 * people (SRS §23.2 rules 4, 5). Each says "not enough data yet" below its minimum. Pure.
 */
export const HOW_WEEKS = 8;
export const HOW_CYCLES = 3;
export const PLANNED_WITHIN_HOURS = 24;
export const PREPARED_DAYS_BEFORE = 28;

/** One point of a trend: a share in whole percent, or days for the runway. */
export interface TrendPoint {
  readonly label: LocalDate;
  readonly value: number;
}

export type Signal =
  | { readonly status: 'ready'; readonly points: readonly TrendPoint[]; readonly latest: number }
  | { readonly status: 'not_enough_data' };

function ready(points: TrendPoint[], minimum: number): Signal {
  const last = points[points.length - 1];
  return points.length < minimum || last === undefined ? { status: 'not_enough_data' } : { status: 'ready', points, latest: last.value };
}

function percent(part: number, whole: number): number {
  return whole <= 0 ? 0 : Math.round((part * 100) / whole);
}

/** 1. Coverage: each Pocket Check's untracked amount as a share of that week's logged spending. */
export function coverageSignal(checks: readonly { readonly date: LocalDate; readonly untrackedMinor: number; readonly loggedMinor: number }[]): Signal {
  const points = [...checks]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-HOW_WEEKS)
    .map((check) => ({ label: check.date, value: percent(check.untrackedMinor, check.untrackedMinor + check.loggedMinor) }));
  return ready(points, 2);
}

/** 2. Planning: whether each income was split into pots within 24 hours, as a running share. */
export function planningSignal(incomes: readonly { readonly date: LocalDate; readonly savedAt: string; readonly splitAt: string | null }[]): Signal {
  const sorted = [...incomes].sort((a, b) => a.savedAt.localeCompare(b.savedAt)).slice(-HOW_CYCLES * 2);
  let planned = 0;
  const points = sorted.map((income, index) => {
    const quick = income.splitAt !== null && Date.parse(income.splitAt) - Date.parse(income.savedAt) <= PLANNED_WITHIN_HOURS * 3_600_000;
    if (quick) planned += 1;
    return { label: income.date, value: percent(planned, index + 1) };
  });
  return ready(points, HOW_CYCLES);
}

/** 3. Preparedness: share of each occasion fund's target planned four weeks before its date. */
export function preparednessSignal(funds: readonly { readonly date: LocalDate; readonly targetMinor: number; readonly plannedByThenMinor: number }[], today: LocalDate): Signal {
  const points = [...funds]
    .filter((fund) => addDays(fund.date, -PREPARED_DAYS_BEFORE) <= today && fund.targetMinor > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((fund) => ({ label: fund.date, value: Math.min(100, percent(fund.plannedByThenMinor, fund.targetMinor)) }));
  return ready(points, 1);
}

/** 4. Worth-it rate: share of each week's tagged purchases marked worth it. */
export function worthSignal(weeks: readonly { readonly from: LocalDate; readonly worth: number; readonly total: number }[]): Signal {
  const points = [...weeks]
    .filter((week) => week.total > 0)
    .sort((a, b) => a.from.localeCompare(b.from))
    .slice(-HOW_WEEKS)
    .map((week) => ({ label: week.from, value: percent(week.worth, week.total) }));
  return ready(points, 2);
}

/**
 * 5. Runway: in each income cycle, the lowest balance divided by that cycle's average day of
 * spending, in whole days (never below 0). `balances` is the balance at the end of each day.
 */
export function runwaySignal(
  cycles: readonly { readonly from: LocalDate; readonly to: LocalDate }[],
  balances: ReadonlyMap<LocalDate, number>,
  dailySpend: ReadonlyMap<LocalDate, number>,
): Signal {
  const points: TrendPoint[] = [];
  for (const cycle of [...cycles].sort((a, b) => a.from.localeCompare(b.from)).slice(-HOW_CYCLES)) {
    const days = daysBetween(cycle.from, cycle.to) + 1;
    if (days < 7) continue;
    let lowest: number | null = null;
    let spent = 0;
    for (let index = 0; index < days; index += 1) {
      const date = addDays(cycle.from, index);
      const balance = balances.get(date);
      if (balance !== undefined && (lowest === null || balance < lowest)) lowest = balance;
      spent += dailySpend.get(date) ?? 0;
    }
    const perDay = Math.floor(spent / days);
    if (lowest === null || perDay <= 0) continue;
    points.push({ label: cycle.from, value: Math.max(0, Math.floor(lowest / perDay)) });
  }
  return ready(points, 1);
}
