import { scaleStep, type CurrencyCode } from '@/domain/money/currency';
import { daysBetween, type LocalDate } from '@/domain/date/local-date';
import { percentileInt } from '@/domain/recurring/stats';

import type { MoneyOnHand } from './money-on-hand';

/**
 * Aaj Koto? (SRS §23.5.1, D-50, D-87), method version 1. One honest number for today, always
 * labelled an estimate and never called a balance.
 *
 *   base       = money on hand now + today's counted spending (so the day starts where it began)
 *   allowance  = (base − reserved) ÷ days until the next income, rounded down to ৳10
 *   today      = allowance − today's counted spending
 *
 * Counted spending is today's expenses outside essential categories and not a bill's Paid entry
 * (bills are already reserved). Essential spending today lowers the base instead.
 */
export const TODAY_METHOD_VERSION = 1;
export const MIN_HISTORY_DAYS = 14;
export const FULL_HISTORY_DAYS = 60;
export const ROUND_TO_MINOR = 1_000;

/** One amount set aside before today's number: a pot, or a bill due before the next income. */
export type ReservedLine =
  | {
      readonly kind: 'pot';
      readonly potId: string;
      readonly name: string;
      readonly amountMinor: number;
      /** Which of the two numbers won (D-50): the unspent plan or the bills linked to it. */
      readonly basis: 'unspent' | 'linked_bills';
      readonly unspentMinor: number;
      readonly linkedBillsMinor: number;
    }
  | { readonly kind: 'bill'; readonly billId: string; readonly name: string; readonly amountMinor: number; readonly dueDate: LocalDate };

export interface PotState {
  readonly potId: string;
  readonly name: string;
  readonly kind: 'bills' | 'family' | 'giving' | 'occasion' | 'personal' | 'custom';
  /** From the current cycle's split; 0 when this income was not split. */
  readonly allocatedMinor: number;
  readonly spentMinor: number;
}

export interface BillDue {
  readonly billId: string;
  readonly name: string;
  readonly dueDate: LocalDate;
  readonly amountMinor: number;
  /** The pot the bill is linked to, if any. */
  readonly potId: string | null;
}

/**
 * Reserved counts each bill once (D-50): per pot the larger of its unspent allocation and its
 * linked bills due before the next income, plus bills linked to no pot. The personal pot is the
 * spending money and is never reserved; bills linked to it count as unlinked.
 */
export function reserve(pots: readonly PotState[], bills: readonly BillDue[]): ReservedLine[] {
  const lines: ReservedLine[] = [];
  const reservingPots = new Set(pots.filter((pot) => pot.kind !== 'personal').map((pot) => pot.potId));
  for (const pot of pots) {
    if (!reservingPots.has(pot.potId)) continue;
    const unspent = Math.max(0, pot.allocatedMinor - pot.spentMinor);
    const linked = bills.filter((bill) => bill.potId === pot.potId).reduce((sum, bill) => sum + bill.amountMinor, 0);
    const amount = Math.max(unspent, linked);
    if (amount <= 0) continue;
    lines.push({
      kind: 'pot',
      potId: pot.potId,
      name: pot.name,
      amountMinor: amount,
      basis: linked > unspent ? 'linked_bills' : 'unspent',
      unspentMinor: unspent,
      linkedBillsMinor: linked,
    });
  }
  for (const bill of bills) {
    if (bill.potId !== null && reservingPots.has(bill.potId)) continue;
    lines.push({ kind: 'bill', billId: bill.billId, name: bill.name, amountMinor: bill.amountMinor, dueDate: bill.dueDate });
  }
  return lines.sort((a, b) => b.amountMinor - a.amountMinor);
}

/** Rounds down to whole ৳10 (scaled to the currency), toward minus infinity. */
export function roundDownToStep(minor: number, currency: CurrencyCode): number {
  const step = scaleStep(ROUND_TO_MINOR, currency);
  return Math.floor(minor / step) * step;
}

export type NeededData = 'history' | 'income_date' | 'money_on_hand';

export type TodayNumber =
  | { readonly kind: 'not_enough_data'; readonly needs: readonly NeededData[]; readonly historyDays: number }
  /** The expected income date has passed: ask for a new date instead of dividing (SRS §23.5.1). */
  | { readonly kind: 'income_late'; readonly expectedDate: LocalDate }
  | {
      readonly kind: 'ready';
      /** What is left for today; may be zero or below. */
      readonly todayMinor: number;
      readonly allowanceMinor: number;
      readonly spentTodayMinor: number;
      readonly baseMinor: number;
      readonly reservedMinor: number;
      readonly reserved: readonly ReservedLine[];
      readonly days: number;
      readonly nextIncomeDate: LocalDate;
      readonly incomeSource: 'regular' | 'irregular' | 'repeating' | 'hand_set';
      readonly onHand: Exclude<MoneyOnHand, { kind: 'not_enough_data' }>;
      /** Bills and pots take everything: "Nothing spare until [date]". */
      readonly nothingSpare: boolean;
      /** With thin or irregular history: how long the rest lasts at the usual pace (days). */
      readonly pace: { readonly lowDays: number; readonly highDays: number } | null;
      readonly historyDays: number;
    };

export interface TodayInput {
  readonly currency: CurrencyCode;
  readonly today: LocalDate;
  readonly onHand: MoneyOnHand;
  readonly firstEntryDate: LocalDate | null;
  readonly income:
    | { readonly kind: 'regular' | 'irregular' | 'repeating' | 'hand_set'; readonly nextDate: LocalDate; readonly late: boolean }
    | { readonly kind: 'not_enough_data' };
  readonly pots: readonly PotState[];
  readonly bills: readonly BillDue[];
  readonly spentTodayMinor: number;
  /** Daily totals of everyday spending over the recent history, one per day (zeros included). */
  readonly dailySpend: readonly number[];
}

export function historyDays(firstEntryDate: LocalDate | null, today: LocalDate): number {
  return firstEntryDate === null ? 0 : daysBetween(firstEntryDate, today) + 1;
}

export function todayNumber(input: TodayInput): TodayNumber {
  const days = historyDays(input.firstEntryDate, input.today);
  const needs: NeededData[] = [];
  if (days < MIN_HISTORY_DAYS) needs.push('history');
  if (input.income.kind === 'not_enough_data') needs.push('income_date');
  if (input.onHand.kind === 'not_enough_data') needs.push('money_on_hand');
  const { income, onHand } = input;
  if (needs.length > 0 || income.kind === 'not_enough_data' || onHand.kind === 'not_enough_data') {
    return { kind: 'not_enough_data', needs, historyDays: days };
  }
  if (income.late || income.nextDate < input.today) return { kind: 'income_late', expectedDate: income.nextDate };

  const until = Math.max(1, daysBetween(input.today, income.nextDate));
  const bills = input.bills.filter((bill) => bill.dueDate < income.nextDate);
  const reserved = reserve(input.pots, bills);
  const reservedMinor = reserved.reduce((sum, line) => sum + line.amountMinor, 0);
  const baseMinor = onHand.amountMinor + input.spentTodayMinor;
  const spare = baseMinor - reservedMinor;
  const allowanceMinor = roundDownToStep(Math.floor(spare / until), input.currency);
  const todayMinor = allowanceMinor - input.spentTodayMinor;

  let pace: { lowDays: number; highDays: number } | null = null;
  if ((days < FULL_HISTORY_DAYS || income.kind === 'irregular') && spare > 0 && input.dailySpend.length > 0) {
    const low = percentileInt(input.dailySpend, 25);
    const high = percentileInt(input.dailySpend, 75);
    if (high > 0) pace = { lowDays: Math.floor(spare / high), highDays: low > 0 ? Math.floor(spare / low) : Math.floor(spare / high) };
  }

  return {
    kind: 'ready',
    todayMinor,
    allowanceMinor,
    spentTodayMinor: input.spentTodayMinor,
    baseMinor,
    reservedMinor,
    reserved,
    days: until,
    nextIncomeDate: income.nextDate,
    incomeSource: income.kind,
    onHand,
    nothingSpare: allowanceMinor <= 0,
    pace,
    historyDays: days,
  };
}
