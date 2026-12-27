import { z } from 'zod';

import { isValidLocalDate } from '@/domain/date/local-date';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';

import { amountInputText, manualEntryFieldsSchema, type EntryForm, type ManualEntryInput } from './manual-entry';
import type { TransactionDetail, TransactionSource } from './transaction';

/** An edit is the same fields as a manual entry, plus the version of the row the user started from. */
export const transactionEditInputSchema = manualEntryFieldsSchema
  .omit({ externalRefHash: true, pasted: true, shopCredit: true })
  .extend({ expectedUpdatedAt: z.string().min(1).max(40) })
  .strict();

export type TransactionEditInput = z.infer<typeof transactionEditInputSchema>;

/**
 * Fields the user may not change for an entry from this source. A receipt entry keeps the
 * total, date and type that were confirmed on the receipt (SRS §8: totals are never changed
 * silently); category, paid to, description and notes stay editable.
 */
export type LockableField = 'type' | 'amount' | 'date';

export function lockedFields(source: TransactionSource): ReadonlySet<LockableField> {
  switch (source) {
    case 'receipt':
      return new Set<LockableField>(['type', 'amount', 'date']);
    case 'recurring':
      // A bill payment stays an expense; the amount and date may be corrected like a typed entry.
      return new Set<LockableField>(['type']);
    case 'reconcile':
      // A count's entry stays what the count made it; its amount and date may still be corrected.
      return new Set<LockableField>(['type']);
    case 'manual':
    case 'voice':
    case 'paste':
      return new Set<LockableField>();
    default: {
      const unknown: never = source;
      throw new Error(`Unknown source ${String(unknown)}`);
    }
  }
}

/** The entry form filled with a saved transaction, as the user would have typed it. */
export function entryFormFromTransaction(transaction: TransactionDetail): EntryForm {
  return {
    type: transaction.type,
    amount: amountInputText(transaction.amountMinor),
    categoryId: transaction.categoryId,
    date: transaction.transactionDate,
    merchant: transaction.merchant ?? '',
    description: transaction.description ?? '',
    notes: transaction.notes ?? '',
    ...(transaction.sphere === undefined ? {} : { sphere: transaction.sphere }),
    moneyPlaceId: transaction.moneyPlace?.id ?? null,
  };
}

/** True when the form differs from what it started as, ignoring surrounding spaces. */
export function hasEntryChanged(form: EntryForm, initial: EntryForm): boolean {
  const keys: readonly (keyof EntryForm)[] = ['type', 'amount', 'categoryId', 'date', 'merchant', 'description', 'notes', 'sphere', 'moneyPlaceId'];
  return keys.some((key) => {
    const a = form[key];
    const b = initial[key];
    return typeof a === 'string' && typeof b === 'string' ? a.trim() !== b.trim() : a !== b;
  });
}

/** The service input for an edit; null while the form cannot be saved. */
export function toEditInput(
  input: ManualEntryInput | null,
  transaction: Pick<TransactionDetail, 'updatedAt'>,
): TransactionEditInput | null {
  return input === null ? null : { ...input, expectedUpdatedAt: transaction.updatedAt };
}

/** The edit that changes only the category, from the row's menu (D-255). */
export function categoryEdit(transaction: TransactionDetail, categoryId: string): TransactionEditInput {
  return {
    id: transaction.id,
    type: transaction.type,
    amountMinor: transaction.amountMinor,
    categoryId,
    transactionDate: transaction.transactionDate,
    merchant: transaction.merchant,
    description: transaction.description,
    notes: transaction.notes,
    ...(transaction.sphere === undefined ? {} : { sphere: transaction.sphere }),
    expectedUpdatedAt: transaction.updatedAt,
  };
}

/** Only a change of date, amount or type can make an edited entry a new duplicate. */
export function needsDuplicateCheck(input: ManualEntryInput, transaction: TransactionDetail): boolean {
  return (
    input.transactionDate !== transaction.transactionDate ||
    input.amountMinor !== transaction.amountMinor ||
    input.type !== transaction.type
  );
}

/**
 * A transaction as stored in the action log before and after an update, delete or restore.
 * Read back with this schema before an undo uses it: the log is data, not trusted code.
 */
export const transactionSnapshotSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: z.enum(['income', 'expense']),
    amountMinor: z.number().int().positive().max(MAX_AMOUNT_MINOR),
    categoryId: z.string().min(1).max(64).nullable(),
    merchant: z.string().nullable(),
    description: z.string().nullable(),
    notes: z.string().nullable(),
    transactionDate: z.string().refine(isValidLocalDate, 'Not a calendar date'),
    source: z.enum(['manual', 'voice', 'receipt', 'recurring', 'reconcile', 'paste']),
    receiptId: z.string().nullable(),
    updatedAt: z.string().min(1),
    deletedAt: z.string().min(1).nullable(),
    /** Absent in logs written before H3. */
    sphere: z.enum(['household', 'business']).optional(),
    /** Absent in logs written before wallets (D-262). */
    moneyPlaceId: z.string().min(1).max(64).nullable().optional(),
  })
  .strict();

export type TransactionSnapshot = z.infer<typeof transactionSnapshotSchema>;

/** The editable fields of a snapshot, as an update writes them. */
export type TransactionChanges = Pick<
  TransactionSnapshot,
  'type' | 'amountMinor' | 'categoryId' | 'merchant' | 'description' | 'notes' | 'transactionDate' | 'sphere' | 'moneyPlaceId'
>;

export function changesOf(snapshot: TransactionChanges): TransactionChanges {
  return {
    type: snapshot.type,
    amountMinor: snapshot.amountMinor,
    categoryId: snapshot.categoryId,
    merchant: snapshot.merchant,
    description: snapshot.description,
    notes: snapshot.notes,
    transactionDate: snapshot.transactionDate,
    ...(snapshot.sphere === undefined ? {} : { sphere: snapshot.sphere }),
    ...(snapshot.moneyPlaceId === undefined ? {} : { moneyPlaceId: snapshot.moneyPlaceId }),
  };
}

export function sameChanges(a: TransactionChanges, b: TransactionChanges): boolean {
  const x = changesOf(a);
  const y = changesOf(b);
  const keys = (Object.keys(x) as (keyof TransactionChanges)[]).filter((key) => key !== 'sphere' && key !== 'moneyPlaceId');
  // A missing sphere or wallet means "unchanged", so an older log or form never resets it.
  const sphereSame = x.sphere === undefined || y.sphere === undefined || x.sphere === y.sphere;
  const placeSame = x.moneyPlaceId === undefined || y.moneyPlaceId === undefined || x.moneyPlaceId === y.moneyPlaceId;
  return sphereSame && placeSame && keys.every((key) => x[key] === y[key]);
}
