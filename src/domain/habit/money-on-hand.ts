import type { LocalDate } from '@/domain/date/local-date';

/**
 * Money on hand (SRS §23.3 v1.5, D-49), method version 1. Pure: the service reads the records,
 * this module adds them up in integer poisha and says which records it used, so the explain
 * screen can show the working.
 */
export const MONEY_ON_HAND_METHOD_VERSION = 1;

export const IOU_KINDS = ['lent', 'borrowed', 'shop_credit', 'repaid_to_me', 'repaid_by_me'] as const;
export type IouKind = (typeof IOU_KINDS)[number];

/** The latest live Pocket Check: what the user counted, as of a local date, at a UTC moment. */
export interface CountAnchor {
  readonly checkId: string;
  readonly asOfDate: LocalDate;
  /** UTC ISO timestamp. */
  readonly countedAt: string;
  readonly totalMinor: number;
}

/** One confirmed record that moves money on hand: an entry or a lending record. */
export interface MoneyMove {
  readonly id: string;
  readonly kind: 'income' | 'expense' | IouKind;
  readonly amountMinor: number;
  readonly date: LocalDate;
  /** UTC ISO timestamp of the first save. */
  readonly createdAt: string;
  /** Set when a Pocket Check created it: it belongs to that count. */
  readonly checkId: string | null;
}

export interface MoneyTerms {
  readonly incomeMinor: number;
  readonly expenseMinor: number;
  readonly borrowedMinor: number;
  readonly repaidToMeMinor: number;
  readonly lentMinor: number;
  readonly repaidByMeMinor: number;
  readonly shopCreditMinor: number;
}

export type MoneyOnHand =
  /** From the latest count plus everything confirmed after it. */
  | {
      readonly kind: 'counted';
      readonly amountMinor: number;
      readonly anchor: CountAnchor;
      readonly terms: MoneyTerms;
      /** Ids of the records counted after the anchor, oldest first. */
      readonly after: readonly string[];
    }
  /**
   * Before the first count: the balance of SRS §6.1 (opening balance + income − expenses). It does
   * not include lending, borrowing or shop credit and is labelled separately.
   */
  | {
      readonly kind: 'opening_balance';
      readonly amountMinor: number;
      readonly since: LocalDate;
      readonly openingMinor: number;
      readonly terms: MoneyTerms;
      readonly after: readonly string[];
    }
  | { readonly kind: 'not_enough_data' };

const ZERO: MoneyTerms = {
  incomeMinor: 0,
  expenseMinor: 0,
  borrowedMinor: 0,
  repaidToMeMinor: 0,
  lentMinor: 0,
  repaidByMeMinor: 0,
  shopCreditMinor: 0,
};

/**
 * True when a record counts after the anchor: dated later than the count's date, or on that date
 * and saved after the count. Records a count created belong to it and never count after it.
 */
export function isAfterCount(move: Pick<MoneyMove, 'date' | 'createdAt' | 'checkId'>, anchor: CountAnchor): boolean {
  if (move.checkId === anchor.checkId) return false;
  if (move.date > anchor.asOfDate) return true;
  return move.date === anchor.asOfDate && move.createdAt > anchor.countedAt;
}

/** Signed effect of one record on money on hand. */
export function signedEffect(move: Pick<MoneyMove, 'kind' | 'amountMinor'>): number {
  switch (move.kind) {
    case 'income':
    case 'borrowed':
    case 'repaid_to_me':
    // Bought on shop credit: the expense is recorded, but the money has not left yet.
    case 'shop_credit':
      return move.amountMinor;
    case 'expense':
    case 'lent':
    case 'repaid_by_me':
      return -move.amountMinor;
    default: {
      const unknown: never = move.kind;
      throw new Error(`Unknown move ${String(unknown)}`);
    }
  }
}

function addTerm(terms: MoneyTerms, move: MoneyMove): MoneyTerms {
  switch (move.kind) {
    case 'income':
      return { ...terms, incomeMinor: terms.incomeMinor + move.amountMinor };
    case 'expense':
      return { ...terms, expenseMinor: terms.expenseMinor + move.amountMinor };
    case 'borrowed':
      return { ...terms, borrowedMinor: terms.borrowedMinor + move.amountMinor };
    case 'repaid_to_me':
      return { ...terms, repaidToMeMinor: terms.repaidToMeMinor + move.amountMinor };
    case 'lent':
      return { ...terms, lentMinor: terms.lentMinor + move.amountMinor };
    case 'repaid_by_me':
      return { ...terms, repaidByMeMinor: terms.repaidByMeMinor + move.amountMinor };
    case 'shop_credit':
      return { ...terms, shopCreditMinor: terms.shopCreditMinor + move.amountMinor };
    default: {
      const unknown: never = move.kind;
      throw new Error(`Unknown move ${String(unknown)}`);
    }
  }
}

function byTime(a: MoneyMove, b: MoneyMove): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

/**
 * Money on hand at the end of `today`. `moves` are confirmed, live records; those dated after
 * `today` are left out. With no count and no opening balance the answer is "not enough data".
 */
export function moneyOnHand(input: {
  readonly anchor: CountAnchor | null;
  readonly openingBalance: { readonly amountMinor: number; readonly date: LocalDate } | null;
  readonly moves: readonly MoneyMove[];
  readonly today: LocalDate;
}): MoneyOnHand {
  const { anchor, openingBalance, today } = input;
  const moves = input.moves.filter((move) => move.date <= today).sort(byTime);

  if (anchor !== null) {
    const after = moves.filter((move) => isAfterCount(move, anchor));
    const terms = after.reduce(addTerm, ZERO);
    const amountMinor = after.reduce((sum, move) => sum + signedEffect(move), anchor.totalMinor);
    return { kind: 'counted', amountMinor, anchor, terms, after: after.map((move) => move.id) };
  }

  if (openingBalance !== null) {
    // SRS §6.1: entries only, from the opening date; lending is not part of this balance.
    const after = moves.filter((move) => (move.kind === 'income' || move.kind === 'expense') && move.date >= openingBalance.date);
    const terms = after.reduce(addTerm, ZERO);
    return {
      kind: 'opening_balance',
      amountMinor: openingBalance.amountMinor + terms.incomeMinor - terms.expenseMinor,
      since: openingBalance.date,
      openingMinor: openingBalance.amountMinor,
      terms,
      after: after.map((move) => move.id),
    };
  }

  return { kind: 'not_enough_data' };
}
