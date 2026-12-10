import { z } from 'zod';

import { medianInt } from '@/domain/recurring/stats';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

/**
 * Pots and Beton Din 60 (SRS §23.5.3). A pot is a label for planned money: the app never claims
 * money was moved, saved or locked (SRS §23.2 rule 9).
 */
export const POT_KINDS = ['bills', 'family', 'giving', 'occasion', 'personal', 'custom'] as const;
export type PotKind = (typeof POT_KINDS)[number];
export const POT_NAME_MAX = 40;

export interface Pot {
  readonly id: string;
  readonly name: string;
  readonly kind: PotKind;
  readonly sortOrder: number;
  readonly archivedAt: string | null;
}

export interface Allocation {
  readonly potId: string;
  readonly amountMinor: number;
}

/** The split opens for an income of at least 0.8 times the usual income (SRS §23.5.3). */
export const SPLIT_TRIGGER_PERCENT = 80;
/** "Usual income" is the median of the last 3 income events (SRS §23.3). */
export const USUAL_INCOME_EVENTS = 3;

/**
 * Full screen or the quiet "Plan this?" link. With no earlier income the first one opens the
 * screen: there is nothing yet to compare it with.
 */
export function splitPrompt(incomeMinor: number, earlierIncomes: readonly number[]): 'screen' | 'link' {
  const recent = earlierIncomes.slice(-USUAL_INCOME_EVENTS);
  if (recent.length === 0) return 'screen';
  return incomeMinor * 100 >= medianInt(recent) * SPLIT_TRIGGER_PERCENT ? 'screen' : 'link';
}

/** `amount × numerator ÷ denominator`, rounded down, without leaving safe integers. */
export function scaleDown(amountMinor: number, numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number((BigInt(amountMinor) * BigInt(numerator)) / BigInt(denominator));
}

/**
 * The pre-filled split (SRS §23.5.3): the bills pot from the bills due before the next income,
 * other pots from the last allocation scaled to the new amount, and the remainder to the personal
 * pot. Pots are filled in order until the income runs out, so the total always matches.
 */
export function prefillSplit(input: {
  readonly incomeMinor: number;
  readonly pots: readonly Pot[];
  readonly billsDueMinor: number;
  /** The previous split, with the income it split. */
  readonly last: { readonly incomeMinor: number; readonly allocations: readonly Allocation[] } | null;
}): Allocation[] {
  const live = input.pots.filter((pot) => pot.archivedAt === null);
  const personal = live.find((pot) => pot.kind === 'personal');
  let left = input.incomeMinor;
  const result: Allocation[] = [];
  for (const pot of live) {
    if (pot.kind === 'personal') continue;
    let wanted = 0;
    const previous = input.last?.allocations.find((allocation) => allocation.potId === pot.id);
    if (pot.kind === 'bills') {
      wanted = input.billsDueMinor;
    } else if (previous !== undefined && input.last !== null) {
      wanted = scaleDown(previous.amountMinor, input.incomeMinor, input.last.incomeMinor);
    }
    const amount = Math.max(0, Math.min(wanted, left));
    left -= amount;
    result.push({ potId: pot.id, amountMinor: amount });
  }
  if (personal !== undefined) result.push({ potId: personal.id, amountMinor: left });
  return result;
}

/** "Same as last time": every pot's previous amount scaled to this income, the rest to personal. */
export function sameAsLast(
  incomeMinor: number,
  pots: readonly Pot[],
  last: { readonly incomeMinor: number; readonly allocations: readonly Allocation[] },
): Allocation[] {
  const live = pots.filter((pot) => pot.archivedAt === null);
  const personal = live.find((pot) => pot.kind === 'personal');
  let left = incomeMinor;
  const result: Allocation[] = [];
  for (const pot of live) {
    if (pot.kind === 'personal') continue;
    const previous = last.allocations.find((allocation) => allocation.potId === pot.id);
    const wanted = previous === undefined ? 0 : scaleDown(previous.amountMinor, incomeMinor, last.incomeMinor);
    const amount = Math.max(0, Math.min(wanted, left));
    left -= amount;
    result.push({ potId: pot.id, amountMinor: amount });
  }
  if (personal !== undefined) result.push({ potId: personal.id, amountMinor: left });
  return result;
}

/**
 * Sets one pot's amount and gives the difference to (or takes it from) the personal pot, so the
 * total stays the income. Returns null when the personal pot cannot cover it.
 */
export function setPotAmount(allocations: readonly Allocation[], pots: readonly Pot[], potId: string, amountMinor: number): Allocation[] | null {
  const personal = pots.find((pot) => pot.kind === 'personal' && pot.archivedAt === null);
  if (personal === undefined || personal.id === potId || amountMinor < 0) return null;
  const current = allocations.find((allocation) => allocation.potId === potId)?.amountMinor ?? 0;
  const personalNow = allocations.find((allocation) => allocation.potId === personal.id)?.amountMinor ?? 0;
  const personalNext = personalNow - (amountMinor - current);
  if (personalNext < 0) return null;
  const next = allocations.map((allocation) => {
    if (allocation.potId === potId) return { ...allocation, amountMinor };
    if (allocation.potId === personal.id) return { ...allocation, amountMinor: personalNext };
    return allocation;
  });
  if (!next.some((allocation) => allocation.potId === potId)) next.push({ potId, amountMinor });
  return next;
}

export const splitInputSchema = z
  .object({
    incomeTransactionId: z.string().min(1).max(64),
    /** The income amount the screen split: refused if the income changed meanwhile. */
    incomeAmountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    allocations: z
      .array(z.object({ potId: z.string().min(1).max(64), amountMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR) }).strict())
      .min(1)
      .max(20),
  })
  .strict();
export type SplitInput = z.infer<typeof splitInputSchema>;

/** Allocations must sum to the income exactly, one per pot (SRS §17 M5 acceptance). */
export function checkSplit(input: SplitInput): 'ok' | 'SUM_MISMATCH' | 'DUPLICATE_POT' {
  const ids = new Set(input.allocations.map((allocation) => allocation.potId));
  if (ids.size !== input.allocations.length) return 'DUPLICATE_POT';
  const total = input.allocations.reduce((sum, allocation) => sum + allocation.amountMinor, 0);
  return total === input.incomeAmountMinor ? 'ok' : 'SUM_MISMATCH';
}

export const newPotInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().trim().min(1).max(POT_NAME_MAX),
    kind: z.enum(POT_KINDS),
  })
  .strict();

/** The pots offered the first time, created only when the user confirms the split. */
export const STARTER_POTS: readonly { readonly kind: PotKind; readonly nameKey: 'plan.pot.starter.bills' | 'plan.pot.starter.family' | 'plan.pot.starter.personal' }[] = [
  { kind: 'bills', nameKey: 'plan.pot.starter.bills' },
  { kind: 'family', nameKey: 'plan.pot.starter.family' },
  { kind: 'personal', nameKey: 'plan.pot.starter.personal' },
];
