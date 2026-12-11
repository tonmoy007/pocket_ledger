import { z } from 'zod';

import { addDays, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

/**
 * 48-Ghonta List (SRS §23.5.10): park the want, not the money. A wish is never a transaction and
 * never appears in any total (invariant 6: hypotheticals stay separate). Two days after it is
 * added, one card asks "Still want it?"; there is no reminder after the first.
 */
export const WISH_NAME_MAX = 80;
export const WISH_NOTE_MAX = 200;
export const WISH_WAIT_DAYS = 2;

export const WISH_STATES = ['waiting', 'bought', 'not_now', 'removed'] as const;
export type WishState = (typeof WISH_STATES)[number];

export const newWishInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().trim().min(1).max(WISH_NAME_MAX),
    amountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    note: z
      .string()
      .trim()
      .max(WISH_NOTE_MAX)
      .nullable()
      .transform((value) => (value === null || value.length === 0 ? null : value)),
  })
  .strict();

export type NewWishInput = z.infer<typeof newWishInputSchema>;

export interface Wish {
  readonly id: string;
  readonly name: string;
  readonly amountMinor: number;
  readonly note: string | null;
  readonly addedOn: LocalDate;
  readonly state: WishState;
  /** Set once its card was shown and answered or put away: it never comes back. */
  readonly remindedOn: LocalDate | null;
  readonly transactionId: string | null;
}

export function askOn(wish: Pick<Wish, 'addedOn'>): LocalDate {
  return addDays(wish.addedOn, WISH_WAIT_DAYS);
}

/** The oldest waiting wish whose two days are up and that has not been asked about yet. */
export function dueWish(wishes: readonly Wish[], today: LocalDate): Wish | null {
  return (
    wishes
      .filter((wish) => wish.state === 'waiting' && wish.remindedOn === null && askOn(wish) <= today)
      .sort((a, b) => a.addedOn.localeCompare(b.addedOn) || a.id.localeCompare(b.id))[0] ?? null
  );
}

export interface PotCompare {
  readonly name: string;
  readonly kind: string;
  /** What the pot holds for this cycle (its plan, or its target for an occasion fund). */
  readonly amountMinor: number;
}

export type WishEquivalent =
  | { readonly kind: 'days'; readonly days: number }
  | { readonly kind: 'whole_pot'; readonly potName: string; readonly potKind: string }
  | { readonly kind: 'share_of_pot'; readonly potName: string; readonly potKind: string; readonly percent: number };

/**
 * What the wish is in the user's own numbers (SRS §23.5.10): days of today's number, and the pot
 * it would take all of or most of. Integer arithmetic only; nothing when there is nothing to compare.
 */
export function equivalents(amountMinor: number, dailyMinor: number | null, pots: readonly PotCompare[]): WishEquivalent[] {
  const found: WishEquivalent[] = [];
  if (dailyMinor !== null && dailyMinor > 0) {
    const days = Math.floor(amountMinor / dailyMinor);
    if (days >= 1) found.push({ kind: 'days', days });
  }
  const candidates = pots.filter((pot) => pot.amountMinor > 0 && pot.kind !== 'bills' && pot.kind !== 'personal');
  const whole = candidates.filter((pot) => amountMinor >= pot.amountMinor).sort((a, b) => b.amountMinor - a.amountMinor)[0];
  if (whole !== undefined) {
    found.push({ kind: 'whole_pot', potName: whole.name, potKind: whole.kind });
  } else {
    const share = candidates
      .map((pot) => ({ pot, percent: Math.floor((amountMinor * 100) / pot.amountMinor) }))
      .filter((item) => item.percent >= 25)
      .sort((a, b) => b.percent - a.percent)[0];
    if (share !== undefined) found.push({ kind: 'share_of_pot', potName: share.pot.name, potKind: share.pot.kind, percent: share.percent });
  }
  return found;
}
