import { z } from 'zod';

import { daysBetween, isValidLocalDate, type LocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

import type { IouKind } from './money-on-hand';

/**
 * Baki Khata (SRS §23.5.7), method version 1: who owes whom, with age. Lending and borrowing are
 * never expenses or income; they move money on hand only (`money-on-hand.ts`). Shop credit is an
 * expense on the day of purchase and a payable until settled. Pure: the service reads the records.
 */
export const PARTY_NAME_MAX = 60;
export const IOU_NOTE_MAX = 200;
/** A quiet Home card for money lent and still open after this many days. */
export const BAKI_CARD_AFTER_DAYS = 28;
/** "Not now" on that card hides it for this many days. */
export const BAKI_CARD_SNOOZE_DAYS = 14;

export const REMINDER_TONES = ['warm', 'neutral', 'brief'] as const;
export type ReminderTone = (typeof REMINDER_TONES)[number];

/** Kinds a person can record from the Baki Khata screen; shop credit comes from the entry form. */
export const HAND_IOU_KINDS = ['lent', 'borrowed', 'repaid_to_me', 'repaid_by_me'] as const satisfies readonly IouKind[];
export type HandIouKind = (typeof HAND_IOU_KINDS)[number];

export const newIouInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    kind: z.enum(HAND_IOU_KINDS),
    /** An existing party, or a typed name (a new one is made, or a live one with the same name reused). */
    partyId: z.string().min(1).max(64).nullable(),
    partyName: z.string().trim().max(PARTY_NAME_MAX).nullable(),
    partyKind: z.enum(['person', 'shop']).default('person'),
    amountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    date: z.string().refine(isValidLocalDate, 'Not a calendar date'),
    note: z
      .string()
      .trim()
      .max(IOU_NOTE_MAX)
      .nullable()
      .transform((value) => (value === null || value.length === 0 ? null : value)),
    /** The wallet the money went out of or came into (D-262). */
    moneyPlaceId: z.string().min(1).max(64).nullable().default(null),
  })
  .strict()
  .refine((value) => value.partyId !== null || (value.partyName !== null && value.partyName.length > 0), 'A party is needed');

export type NewIouInput = z.infer<typeof newIouInputSchema>;

export interface IouRecord {
  readonly id: string;
  readonly partyId: string;
  readonly kind: IouKind;
  readonly amountMinor: number;
  readonly date: LocalDate;
  readonly note: string | null;
  /** The expense a shop-credit purchase recorded. */
  readonly transactionId: string | null;
  readonly createdAt: string;
}

export interface Party {
  readonly id: string;
  readonly name: string;
  readonly kind: 'person' | 'shop';
}

/** One side of a party's balance: what is still open and since when. */
export interface OpenSide {
  readonly openMinor: number;
  /** Date of the oldest record not yet covered by repayments; null when nothing is open. */
  readonly since: LocalDate | null;
  /** Days since `since`, 0 when nothing is open. */
  readonly ageDays: number;
}

export interface PartyBalance {
  readonly party: Party;
  /** Money lent and not yet repaid to the user. */
  readonly owesMe: OpenSide;
  /** Money borrowed or bought on credit and not yet repaid by the user. */
  readonly iOwe: OpenSide;
  readonly lastDate: LocalDate | null;
  readonly recordCount: number;
}

const EMPTY: OpenSide = { openMinor: 0, since: null, ageDays: 0 };

function byDate(a: IouRecord, b: IouRecord): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

/**
 * Oldest-first matching: repayments cover the oldest amounts first, so the age is the age of the
 * oldest amount still open. Repayments above what was owed leave nothing open (never negative).
 */
export function openSide(owed: readonly IouRecord[], repaid: readonly IouRecord[], today: LocalDate): OpenSide {
  let left = repaid.reduce((sum, record) => sum + record.amountMinor, 0);
  let openMinor = 0;
  let since: LocalDate | null = null;
  for (const record of [...owed].sort(byDate)) {
    const covered = Math.min(left, record.amountMinor);
    left -= covered;
    const rest = record.amountMinor - covered;
    if (rest > 0) {
      openMinor += rest;
      if (since === null) since = record.date;
    }
  }
  if (openMinor === 0 || since === null) return EMPTY;
  return { openMinor, since, ageDays: Math.max(0, daysBetween(since, today)) };
}

export function partyBalance(party: Party, records: readonly IouRecord[], today: LocalDate): PartyBalance {
  const mine = records.filter((record) => record.partyId === party.id && record.date <= today);
  const of = (...kinds: IouKind[]) => mine.filter((record) => kinds.includes(record.kind));
  const dates = mine.map((record) => record.date).sort();
  return {
    party,
    owesMe: openSide(of('lent'), of('repaid_to_me'), today),
    iOwe: openSide(of('borrowed', 'shop_credit'), of('repaid_by_me'), today),
    lastDate: dates[dates.length - 1] ?? null,
    recordCount: mine.length,
  };
}

/** Every party with a record, open balances first (largest owed to the user, then owed by the user). */
export function balances(parties: readonly Party[], records: readonly IouRecord[], today: LocalDate): PartyBalance[] {
  return parties
    .map((party) => partyBalance(party, records, today))
    .filter((balance) => balance.recordCount > 0)
    .sort((a, b) => {
      const openA = a.owesMe.openMinor + a.iOwe.openMinor > 0 ? 0 : 1;
      const openB = b.owesMe.openMinor + b.iOwe.openMinor > 0 ? 0 : 1;
      if (openA !== openB) return openA - openB;
      return (b.lastDate ?? '').localeCompare(a.lastDate ?? '') || a.party.name.localeCompare(b.party.name);
    });
}

export interface BakiTotals {
  readonly owedToMeMinor: number;
  readonly iOweMinor: number;
  readonly shopCreditMinor: number;
}

export function totals(list: readonly PartyBalance[]): BakiTotals {
  let owedToMeMinor = 0;
  let iOweMinor = 0;
  let shopCreditMinor = 0;
  for (const balance of list) {
    owedToMeMinor += balance.owesMe.openMinor;
    if (balance.party.kind === 'shop') shopCreditMinor += balance.iOwe.openMinor;
    else iOweMinor += balance.iOwe.openMinor;
  }
  return { owedToMeMinor, iOweMinor, shopCreditMinor };
}

/** A repayment may not exceed what is open on that side; there is nothing to repay otherwise. */
export function repaymentProblem(kind: HandIouKind, amountMinor: number, balance: PartyBalance | null): 'NOTHING_OPEN' | 'MORE_THAN_OPEN' | null {
  if (kind !== 'repaid_to_me' && kind !== 'repaid_by_me') return null;
  const open = balance === null ? 0 : kind === 'repaid_to_me' ? balance.owesMe.openMinor : balance.iOwe.openMinor;
  if (open === 0) return 'NOTHING_OPEN';
  return amountMinor > open ? 'MORE_THAN_OPEN' : null;
}

/**
 * The quiet Home card (SRS §23.5.7): the oldest amount lent that is still open after four weeks.
 * Only money owed to the user; cards about money the user owes are never shown, so there is no
 * urgency wording (the Baki Khata screen still lists them).
 */
export function bakiCard(list: readonly PartyBalance[], snoozed: ReadonlySet<string>): PartyBalance | null {
  return (
    [...list]
      .filter((balance) => balance.owesMe.openMinor > 0 && balance.owesMe.ageDays >= BAKI_CARD_AFTER_DAYS && !snoozed.has(balance.party.id))
      .sort((a, b) => b.owesMe.ageDays - a.owesMe.ageDays || a.party.id.localeCompare(b.party.id))[0] ?? null
  );
}

/** Whole weeks for "6 weeks"; under two weeks the screen says days. */
export function ageWeeks(ageDays: number): number {
  return Math.floor(ageDays / 7);
}

/**
 * Why a record cannot be deleted by itself, given every record of the same party. A shop-credit
 * purchase belongs to its entry. A loan stays while repayments already count against it, because
 * the rest of them would settle a later loan that nobody paid back.
 */
export function deleteProblem(record: IouRecord, records: readonly IouRecord[]): 'FROM_ENTRY' | 'HAS_REPAYMENTS' | null {
  if (record.transactionId !== null) return 'FROM_ENTRY';
  if (record.kind === 'repaid_to_me' || record.kind === 'repaid_by_me') return null;
  const mine = record.kind === 'lent';
  const sum = (...kinds: IouKind[]) => records.filter((row) => kinds.includes(row.kind)).reduce((total, row) => total + row.amountMinor, 0);
  const owed = mine ? sum('lent') : sum('borrowed', 'shop_credit');
  const repaid = mine ? sum('repaid_to_me') : sum('repaid_by_me');
  return owed - record.amountMinor < repaid ? 'HAS_REPAYMENTS' : null;
}
