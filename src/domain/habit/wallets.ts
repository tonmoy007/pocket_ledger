import { z } from 'zod';

import { isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import type { TransactionSource } from '@/domain/transaction/transaction';

import { isAfterCount, moneyOnHand, signedEffect, type CountAnchor, type MoneyMove, type MoneyOnHand } from './money-on-hand';
import type { PasteProvider } from './paste-message';
import type { MoneyPlace, MoneyPlaceKind } from './pocket-check';

/**
 * A running balance per wallet (D-262), method version 1. A wallet is a money place of the Pocket
 * Check. Its balance is what was counted there last, plus what came in and minus what went out
 * since. Nothing is stored, so an edit, a delete or an Undo is always reflected, and the next count
 * puts right whatever was forgotten. Pure: the service reads the records.
 */
export const WALLET_BALANCE_METHOD_VERSION = 1;

/** A record that moves money on hand, with the wallet it moved in. */
export interface WalletMove extends MoneyMove {
  /** Null is "Not set". */
  readonly placeId: string | null;
}

/** The user's own money moved between two wallets: neither income nor spending. */
export interface WalletTransfer {
  readonly id: string;
  readonly fromPlaceId: string;
  readonly toPlaceId: string;
  readonly amountMinor: number;
  readonly date: LocalDate;
  readonly note: string | null;
  /** UTC ISO timestamps. */
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type WalletBalance =
  | {
      readonly kind: 'counted';
      readonly balanceMinor: number;
      readonly countedMinor: number;
      readonly inMinor: number;
      readonly outMinor: number;
      readonly movedInMinor: number;
      readonly movedOutMinor: number;
    }
  /** Not part of the last Pocket Check, so what was in it is unknown. */
  | { readonly kind: 'not_counted' };

export interface WalletBalances {
  readonly balances: ReadonlyMap<string, WalletBalance>;
  /**
   * Money on hand that is in none of the counted wallets shown: entries without a wallet since the
   * count, and wallets not counted yet or removed. Null before the first count. Wallet balances
   * plus this are always exactly money on hand.
   */
  readonly elsewhereMinor: number | null;
  readonly onHand: MoneyOnHand;
}

export function walletBalances(input: {
  readonly places: readonly Pick<MoneyPlace, 'id'>[];
  readonly anchor: CountAnchor | null;
  /** What the last count found in each place. */
  readonly counts: ReadonlyMap<string, number>;
  readonly moves: readonly WalletMove[];
  readonly transfers: readonly WalletTransfer[];
  readonly today: LocalDate;
}): WalletBalances {
  const { places, anchor, counts, today } = input;
  const onHand = moneyOnHand({ anchor, openingBalance: null, moves: input.moves, today });
  if (anchor === null || onHand.kind !== 'counted') {
    return { balances: new Map(places.map((place) => [place.id, { kind: 'not_counted' }])), elsewhereMinor: null, onHand };
  }
  const moves = input.moves.filter((move) => move.placeId !== null && move.date <= today && isAfterCount(move, anchor));
  const transfers = input.transfers.filter((transfer) => countsAfter(transfer, anchor, today));
  const balances = new Map<string, WalletBalance>();
  let shown = 0;
  for (const place of places) {
    const countedMinor = counts.get(place.id);
    if (countedMinor === undefined) {
      balances.set(place.id, { kind: 'not_counted' });
      continue;
    }
    let inMinor = 0;
    let outMinor = 0;
    for (const move of moves) {
      if (move.placeId !== place.id) continue;
      const effect = signedEffect(move);
      if (effect > 0) inMinor += effect;
      else outMinor -= effect;
    }
    let movedInMinor = 0;
    let movedOutMinor = 0;
    for (const transfer of transfers) {
      if (transfer.toPlaceId === place.id) movedInMinor += transfer.amountMinor;
      if (transfer.fromPlaceId === place.id) movedOutMinor += transfer.amountMinor;
    }
    const balanceMinor = countedMinor + inMinor - outMinor + movedInMinor - movedOutMinor;
    shown += balanceMinor;
    balances.set(place.id, { kind: 'counted', balanceMinor, countedMinor, inMinor, outMinor, movedInMinor, movedOutMinor });
  }
  return { balances, elsewhereMinor: onHand.amountMinor - shown, onHand };
}

/** True when a transfer changes balances: made after the last count, and not in the future. */
export function countsAfter(transfer: Pick<WalletTransfer, 'date' | 'createdAt'>, anchor: CountAnchor | null, today: LocalDate): boolean {
  return anchor !== null && transfer.date <= today && isAfterCount({ ...transfer, checkId: null }, anchor);
}

/** What a Pocket Check recorded belongs to that count, not to a wallet. */
export function canHaveWallet(entry: { readonly source: TransactionSource; readonly onShopCredit: boolean }): boolean {
  return entry.source !== 'reconcile' && !entry.onShopCredit;
}

/** The wallet kind a message's sender stands for; Rocket and Upay have no kind of their own. */
const PROVIDER_KIND: Readonly<Record<PasteProvider, MoneyPlaceKind>> = { bkash: 'bkash', nagad: 'nagad', bank: 'bank', rocket: 'other', upay: 'other' };

/**
 * The wallet a pasted message belongs to (D-264): the only wallet of the sender's kind, or the only
 * one whose name has the sender's name in it. Two that fit, or none, is no answer: the user picks.
 */
export function walletForProvider<T extends Pick<MoneyPlace, 'name' | 'kind'>>(provider: PasteProvider, places: readonly T[]): T | null {
  const named = places.filter((place) => place.name.toLocaleLowerCase('en').includes(provider));
  const ofKind = provider === 'rocket' || provider === 'upay' ? [] : places.filter((place) => place.kind === PROVIDER_KIND[provider]);
  const [match, another] = ofKind.length > 0 ? ofKind : named;
  return match !== undefined && another === undefined ? match : null;
}

export const TRANSFER_NOTE_MAX = 200;
const id = z.string().min(1).max(64);
const amount = z.number().int().positive().max(MAX_AMOUNT_MINOR);
const note = z
  .string()
  .trim()
  .max(TRANSFER_NOTE_MAX)
  .nullable()
  .transform((value) => (value === null || value.length === 0 ? null : value));

export const transferInputSchema = z
  .object({
    /** Made when the screen opens, so a second tap on Save writes nothing. */
    id,
    fromPlaceId: id,
    toPlaceId: id,
    amountMinor: amount,
    date: z.string().refine(isValidLocalDate, 'Not a calendar date'),
    note,
    /** What the bank or wallet charged for the move: saved with it as an expense from the first wallet. */
    charge: z.object({ transactionId: id, amountMinor: amount, description: z.string().trim().min(1).max(200) }).strict().nullable(),
    /** Set when changing a saved transfer: the version the user started from. */
    expectedUpdatedAt: z.string().min(1).max(40).nullable(),
  })
  .strict()
  .refine((value) => value.fromPlaceId !== value.toPlaceId, { message: 'Two different wallets are needed', path: ['toPlaceId'] })
  .refine((value) => value.expectedUpdatedAt === null || value.charge === null, { message: 'A charge is its own entry once saved', path: ['charge'] });

export type TransferInput = z.infer<typeof transferInputSchema>;

/** A transfer as the action log keeps it. Read back with this schema before an undo uses it. */
export const transferSnapshotSchema = z
  .object({
    id,
    fromPlaceId: id,
    toPlaceId: id,
    amountMinor: amount,
    date: z.string().refine(isValidLocalDate, 'Not a calendar date'),
    note: z.string().nullable(),
    updatedAt: z.string().min(1),
    deletedAt: z.string().min(1).nullable(),
  })
  .strict();

export type TransferSnapshot = z.infer<typeof transferSnapshotSchema>;
