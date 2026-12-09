import { isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';

import type { OpeningBalance } from './settings';

/** What the user typed, as typed. */
export interface OpeningBalanceForm {
  readonly amount: string;
  readonly date: string;
}

export type OpeningBalanceProblem = 'amount_invalid' | 'date_invalid' | 'date_future';

export type OpeningBalanceEvaluation =
  | { readonly ok: true; readonly value: OpeningBalance }
  | { readonly ok: false; readonly problems: ReadonlySet<OpeningBalanceProblem> };

/** Empty amount and today's date for a new one; the saved values to change an existing one. */
export function openingBalanceForm(current: OpeningBalance | null, today: LocalDate): OpeningBalanceForm {
  if (current === null) return { amount: '', date: today };
  return { amount: formatAmountForInput(current.amountMinor), date: current.date };
}

/** Zero is a valid opening balance; a date after today is not (SRS §6.1). */
export function evaluateOpeningBalance(form: OpeningBalanceForm, today: LocalDate): OpeningBalanceEvaluation {
  const problems = new Set<OpeningBalanceProblem>();
  const amountMinor = form.amount.trim().length === 0 ? null : parseAmountToMinor(form.amount);
  if (amountMinor === null) problems.add('amount_invalid');
  const date = form.date.trim();
  if (!isValidLocalDate(date)) problems.add('date_invalid');
  else if (date > today) problems.add('date_future');
  if (amountMinor === null || problems.size > 0) return { ok: false, problems };
  return { ok: true, value: { amountMinor, date } };
}
