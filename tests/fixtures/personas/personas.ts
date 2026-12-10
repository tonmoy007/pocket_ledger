import { addDays, type LocalDate } from '@/domain/date/local-date';
import type { IncomeEvent } from '@/domain/income/income-cycle';
import type { HistoryEntry } from '@/domain/recurring/detection';
import { addMonthsClamped } from '@/domain/recurring/schedule';
import { toMerchantKey } from '@/domain/merchant/merchant-key';

/**
 * Synthetic persona ledgers for recurring detection and the income cycle (SRS §17 M4a, §18.4).
 * Deterministic (seeded), made up, with the everyday noise real ledgers have: daily food and
 * transport, shops visited often at random amounts, payments a day or two late.
 */

export interface Persona {
  readonly name: string;
  readonly today: LocalDate;
  readonly expenses: readonly HistoryEntry[];
  readonly incomes: readonly IncomeEvent[];
}

/** Small linear congruential generator: the same ledger every run. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

class Ledger {
  private n = 0;
  readonly expenses: HistoryEntry[] = [];
  readonly incomes: IncomeEvent[] = [];

  expense(date: LocalDate, amountMinor: number, merchant: string | null, categoryId: string): void {
    this.n += 1;
    this.expenses.push({ id: `e${this.n}`, date, amountMinor, merchant, merchantKey: toMerchantKey(merchant), categoryId });
  }

  income(date: LocalDate, amountMinor: number): void {
    this.incomes.push({ date, amountMinor });
  }
}

function monthly(from: LocalDate, until: LocalDate, day: number, each: (date: LocalDate, index: number) => void): void {
  for (let i = 0; ; i += 1) {
    const date = addMonthsClamped(from, i, day);
    if (date > until) return;
    each(date, i);
  }
}

function daily(from: LocalDate, until: LocalDate, each: (date: LocalDate) => void): void {
  for (let date = from; date <= until; date = addDays(date, 1)) each(date);
}

const TODAY = '2026-12-10';
const START = '2025-12-01';

/** Rina: salaried, pays rent, internet, Netflix and a variable electricity bill. */
export function salaried(): Persona {
  const r = rng(7);
  const l = new Ledger();
  monthly(START, TODAY, 1, (date) => l.income(addDays(date, r() < 0.2 ? 1 : 0), 6_500_000));
  monthly(START, TODAY, 5, (date) => l.expense(addDays(date, Math.floor(r() * 3)), 1_800_000, 'Landlord Karim', 'cat_housing'));
  monthly(START, TODAY, 7, (date) => l.expense(addDays(date, Math.floor(r() * 2)), 120_000, 'Link3', 'cat_utilities'));
  monthly(START, TODAY, 15, (date) => l.expense(date, 80_000, 'Netflix', 'cat_entertainment'));
  monthly(START, TODAY, 20, (date) => l.expense(addDays(date, Math.floor(r() * 4)), 150_000 + Math.floor(r() * 120_000), 'DESCO', 'cat_utilities'));
  daily(START, TODAY, (date) => {
    l.expense(date, 5_000 + Math.floor(r() * 30_000), r() < 0.3 ? 'Karim Tea Stall' : null, 'cat_food');
    if (r() < 0.6) l.expense(date, 3_000 + Math.floor(r() * 20_000), null, 'cat_transportation');
    if (r() < 0.25) l.expense(date, 20_000 + Math.floor(r() * 300_000), 'Shwapno', 'cat_groceries');
  });
  return { name: 'salaried', today: TODAY, expenses: l.expenses, incomes: l.incomes };
}

/** Tanvir: freelancer, paid at irregular gaps, a weekly mobile pack, no other bills. */
export function freelancer(): Persona {
  const r = rng(11);
  const l = new Ledger();
  for (let date = START; date <= TODAY; date = addDays(date, 12 + Math.floor(r() * 30))) {
    l.income(date, 1_500_000 + Math.floor(r() * 4_000_000));
  }
  for (let date = '2025-12-03'; date <= TODAY; date = addDays(date, 7)) l.expense(date, 29_900, 'GP Weekly Pack', 'cat_utilities');
  daily(START, TODAY, (date) => {
    if (r() < 0.8) l.expense(date, 8_000 + Math.floor(r() * 40_000), null, 'cat_food');
    if (r() < 0.15) l.expense(date, 50_000 + Math.floor(r() * 400_000), 'Daraz', 'cat_shopping');
  });
  return { name: 'freelancer', today: TODAY, expenses: l.expenses, incomes: l.incomes };
}

/** Mitu: student with a monthly allowance and no bills; only noise. */
export function student(): Persona {
  const r = rng(3);
  const l = new Ledger();
  monthly('2026-09-01', TODAY, 3, (date) => l.income(date, 800_000));
  daily('2026-06-01', TODAY, (date) => {
    if (r() < 0.9) l.expense(date, 2_000 + Math.floor(r() * 15_000), r() < 0.5 ? 'Campus Canteen' : null, 'cat_food');
    if (r() < 0.1) l.expense(date, 10_000 + Math.floor(r() * 60_000), 'Nilkhet Books', 'cat_education');
  });
  return { name: 'student', today: TODAY, expenses: l.expenses, incomes: l.incomes };
}
