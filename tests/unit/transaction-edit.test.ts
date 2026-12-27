import { evaluateEntry, toManualEntryInput } from '@/domain/transaction/manual-entry';
import type { TransactionDetail } from '@/domain/transaction/transaction';
import {
  entryFormFromTransaction,
  hasEntryChanged,
  lockedFields,
  needsDuplicateCheck,
  sameChanges,
  toEditInput,
  transactionEditInputSchema,
  transactionSnapshotSchema,
} from '@/domain/transaction/transaction-edit';

const TODAY = '2026-12-09';

function detail(overrides: Partial<TransactionDetail> = {}): TransactionDetail {
  return {
    id: 'tx-1',
    type: 'expense',
    amountMinor: 125050,
    categoryId: 'cat_food',
    categoryName: 'Food',
    categoryIcon: 'food',
    categoryColor: '#E76F51',
    categoryIsDefault: true,
    merchant: 'Karim Tea Stall',
    description: null,
    notes: 'with friends',
    transactionDate: '2026-12-08',
    source: 'manual',
    receiptId: null,
    receiptItemCount: 0,
    receiptCount: 0,
    otherCategoryCount: 0,
    partMinor: 125050,
    categoryParts: [],
    oneCategory: false,
    createdAt: '2026-12-08T06:00:00.000Z',
    updatedAt: '2026-12-08T06:00:00.000Z',
    receipts: [],
    moneyPlace: null,
    onShopCredit: false,
    ...overrides,
  };
}

describe('transaction edit', () => {
  it('fills the form as the user would have typed it', () => {
    expect(entryFormFromTransaction(detail())).toEqual({
      type: 'expense',
      amount: '1250.50',
      categoryId: 'cat_food',
      date: '2026-12-08',
      merchant: 'Karim Tea Stall',
      description: '',
      notes: 'with friends',
      moneyPlaceId: null,
    });
    expect(entryFormFromTransaction(detail({ amountMinor: 50000 })).amount).toBe('500');
  });

  it('round-trips an unchanged form to the same amount, with no change seen', () => {
    const form = entryFormFromTransaction(detail());
    const evaluation = evaluateEntry(form, TODAY);
    expect(evaluation.amountMinor).toBe(125050);
    expect(hasEntryChanged(form, form)).toBe(false);
    expect(hasEntryChanged({ ...form, merchant: ' Karim Tea Stall ' }, form)).toBe(false);
    expect(hasEntryChanged({ ...form, amount: '1250.5' }, form)).toBe(true);
    expect(hasEntryChanged({ ...form, categoryId: 'cat_transport' }, form)).toBe(true);
  });

  it('locks the total and type of a receipt entry, not its date', () => {
    expect([...lockedFields('receipt')].sort()).toEqual(['amount', 'type']);
    expect(lockedFields('manual').size).toBe(0);
    expect(lockedFields('voice').size).toBe(0);
  });

  it('builds a strict edit input that names the version it started from', () => {
    const transaction = detail();
    const form = { ...entryFormFromTransaction(transaction), amount: '99' };
    const input = toEditInput(toManualEntryInput(form, evaluateEntry(form, TODAY), transaction.id), transaction);
    expect(input).toMatchObject({ id: 'tx-1', amountMinor: 9900, expectedUpdatedAt: transaction.updatedAt });
    expect(transactionEditInputSchema.safeParse(input).success).toBe(true);
    expect(transactionEditInputSchema.safeParse({ ...input, source: 'receipt' }).success).toBe(false);
    expect(transactionEditInputSchema.safeParse({ ...input, expectedUpdatedAt: undefined }).success).toBe(false);

    const empty = { ...form, amount: '' };
    expect(toEditInput(toManualEntryInput(empty, evaluateEntry(empty, TODAY), 'tx-1'), transaction)).toBeNull();
  });

  it('checks for duplicates only when date, amount or type changed', () => {
    const transaction = detail();
    const base = {
      id: 'tx-1',
      type: 'expense' as const,
      amountMinor: 125050,
      categoryId: 'cat_transport',
      transactionDate: '2026-12-08',
      merchant: 'Other',
      description: null,
      notes: null,
    };
    expect(needsDuplicateCheck(base, transaction)).toBe(false);
    expect(needsDuplicateCheck({ ...base, amountMinor: 1 }, transaction)).toBe(true);
    expect(needsDuplicateCheck({ ...base, transactionDate: '2026-12-07' }, transaction)).toBe(true);
    expect(needsDuplicateCheck({ ...base, type: 'income' }, transaction)).toBe(true);
  });

  it('reads back only well-formed snapshots from the action log', () => {
    const snapshot = {
      id: 'tx-1',
      type: 'expense',
      amountMinor: 100,
      categoryId: null,
      merchant: null,
      description: null,
      notes: null,
      transactionDate: '2026-12-08',
      source: 'manual',
      receiptId: null,
      updatedAt: '2026-12-08T06:00:00.000Z',
      deletedAt: null,
    };
    expect(transactionSnapshotSchema.safeParse(snapshot).success).toBe(true);
    for (const broken of [
      { ...snapshot, amountMinor: 1.5 },
      { ...snapshot, amountMinor: 0 },
      { ...snapshot, transactionDate: '2026-02-30' },
      { ...snapshot, extra: true },
      null,
      'text',
    ]) {
      expect(transactionSnapshotSchema.safeParse(broken).success).toBe(false);
    }
  });

  it('compares only the editable fields', () => {
    const a = { type: 'expense' as const, amountMinor: 1, categoryId: 'c', merchant: null, description: null, notes: null, transactionDate: '2026-12-08' };
    expect(sameChanges(a, { ...a })).toBe(true);
    expect(sameChanges(a, { ...a, notes: '' })).toBe(false);
  });
});
