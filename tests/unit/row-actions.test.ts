import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { swipeRelease } from '@/components/swipe-release';
import { deleteProblem, type IouRecord } from '@/domain/habit/baki';
import { incomeCycle, type IncomeEvent } from '@/domain/income/income-cycle';
import { plannedIncome } from '@/domain/income/planned-income';
import { addAgainParams, canCopyEntry, nextAfterEntry, repeatParams } from '@/domain/transaction/entry-copy';
import { parsePrefill } from '@/features/bills/candidate-params';

const read = (file: string) => readFileSync(join(__dirname, '../../src', file), 'utf8');

describe('a row let go after a swipe (D-255)', () => {
  it('shows the action after a short swipe and runs it only after a long one', () => {
    expect(swipeRelease(-20, 0, 328)).toBe('closed');
    expect(swipeRelease(-60, 0, 328)).toBe('open');
    expect(swipeRelease(-150, 0, 328)).toBe('open');
    expect(swipeRelease(-200, 0, 328)).toBe('run');
  });

  it('never runs from a quick short flick, and closes on a flick back', () => {
    expect(swipeRelease(-90, -5000, 328)).toBe('open');
    expect(swipeRelease(-90, 5000, 328)).toBe('closed');
    expect(swipeRelease(0, 0, 328)).toBe('closed');
  });
});

describe('row gestures on the screens (D-255)', () => {
  it('keeps the sideways swipe of Home (Settings) and Reports (periods): only the menu is offered there', () => {
    for (const file of ['features/dashboard/dashboard-screen.tsx', 'features/reports/reports-screen.tsx']) {
      const source = read(file);
      expect(source).toContain('onMenu={() => entries.open(item)}');
      expect(source).not.toContain('swipe={{');
    }
    expect(read('features/transactions/transactions-screen.tsx')).toContain('swipe={{');
  });

  it('names every swipe as an action for screen readers', () => {
    for (const file of ['features/transactions/transactions-screen.tsx', 'features/bills/bills-screen.tsx', 'features/shopping/shopping-list-screen.tsx', 'features/loop/party-screen.tsx']) {
      const source = read(file);
      expect(source).toContain('<SwipeRow');
      expect(source).toContain('rowActionProps(');
    }
  });
});

describe('making an entry again, or repeating it (D-255, D-256)', () => {
  const entry = {
    type: 'expense',
    amountMinor: 120_050,
    categoryId: 'cat_utilities',
    merchant: 'Link3',
    description: 'Internet',
    notes: null,
    transactionDate: '2026-11-30',
    source: 'manual',
    moneyPlace: null,
  } as const;

  it('fills a new entry without its date', () => {
    expect(addAgainParams(entry)).toEqual({ type: 'expense', amount: '1200.50', categoryId: 'cat_utilities', merchant: 'Link3', description: 'Internet' });
    // The same wallet again; the form refuses it if it was removed since.
    expect(addAgainParams({ ...entry, moneyPlace: { id: 'bkash', name: 'bKash', kind: 'bkash' } })).toMatchObject({ moneyPlaceId: 'bkash' });
  });

  it('brings items typed by hand along, never those of a receipt (D-271)', () => {
    const receipt = (typed: boolean) => ({ ...entry, id: 'e', receipts: [{ typed }] }) as unknown as Parameters<typeof addAgainParams>[0];
    expect(addAgainParams(receipt(true))).toMatchObject({ itemsFrom: 'e' });
    expect(addAgainParams(receipt(false))).not.toHaveProperty('itemsFrom');
  });

  it('fills the repeat form and survives the trip through route parameters', () => {
    const params = repeatParams(entry, 'Utilities', '2026-12-27');
    expect(parsePrefill(params)).toEqual({
      type: 'expense',
      from: 'entry',
      name: 'Internet',
      amountMinor: 120_050,
      categoryId: 'cat_utilities',
      merchant: 'Link3',
      frequency: 'monthly',
      nextDueDate: '2026-12-30',
      lastDate: '2026-11-30',
    });
    expect(repeatParams({ ...entry, merchant: null, description: null }, 'Utilities', '2026-12-27').name).toBe('Utilities');
  });

  it('never makes the entry just recorded due again', () => {
    const monthly = { frequency: 'monthly', intervalDays: null } as const;
    expect(nextAfterEntry(monthly, '2026-12-27', '2026-12-27')).toBe('2027-01-27');
    expect(nextAfterEntry(monthly, '2026-11-27', '2026-12-27')).toBe('2027-01-27');
    expect(nextAfterEntry({ frequency: 'quarterly', intervalDays: null }, '2026-11-30', '2026-12-27')).toBe('2027-02-28');
    expect(nextAfterEntry({ frequency: 'custom', intervalDays: 10 }, '2026-12-20', '2026-12-27')).toBe('2026-12-30');
    // Dated ahead: the next one follows that date, not today.
    expect(nextAfterEntry(monthly, '2027-01-05', '2026-12-27')).toBe('2027-02-05');
  });

  it('leaves out what a Pocket Check recorded', () => {
    expect(canCopyEntry({ source: 'reconcile' })).toBe(false);
    expect(canCopyEntry({ source: 'receipt' })).toBe(true);
  });
});

describe('the next income from income that repeats (D-256)', () => {
  const salary = { name: 'Salary', frequency: 'monthly', intervalDays: null, anchorDate: '2026-11-25' } as const;

  it('waits three days for "Received", then looks to the next date', () => {
    expect(plannedIncome(salary, 5_000_000, ['2026-12-25'], '2026-12-25', '2026-12-27').nextDate).toBe('2026-12-25');
    expect(plannedIncome(salary, 5_000_000, ['2026-12-25'], '2026-12-25', '2026-12-29').nextDate).toBe('2027-01-25');
  });

  it('moves on once an early income is received', () => {
    expect(plannedIncome(salary, 5_000_000, [], '2026-12-25', '2026-12-23').nextDate).toBe('2027-01-25');
  });

  const months = ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'];
  const history = (amountMinor: number): IncomeEvent[] => months.map((date) => ({ date, amountMinor }));
  const planned = { name: 'Rent received', nextDate: '2027-01-10', amountMinor: 500_000, yearlyMinor: 6_000_000 };

  it('comes before a guess, after the date the user set, and never replaces a bigger regular income', () => {
    expect(incomeCycle([], '2026-12-27', null, planned)).toMatchObject({ kind: 'repeating', nextDate: '2027-01-10', name: 'Rent received', late: false });
    expect(incomeCycle([], '2026-12-27', '2027-01-02', planned)).toMatchObject({ kind: 'hand_set', nextDate: '2027-01-02' });
    expect(incomeCycle(history(5_000_000), '2026-12-27', null, planned)).toMatchObject({ kind: 'regular', nextDate: '2027-01-01' });
    // The same income typed a little lower than the history still counts as the user's own.
    expect(incomeCycle(history(510_000), '2026-12-27', null, planned)).toMatchObject({ kind: 'repeating' });
  });
});

describe('deleting a Baki Khata record (D-255)', () => {
  const record = (id: string, kind: IouRecord['kind'], amountMinor: number, transactionId: string | null = null): IouRecord => ({
    id,
    partyId: 'p',
    kind,
    amountMinor,
    date: '2026-12-01',
    note: null,
    transactionId,
    createdAt: id,
  });

  it('keeps a loan that repayments already count against', () => {
    const lent = record('1', 'lent', 1000);
    const back = record('2', 'repaid_to_me', 400);
    expect(deleteProblem(lent, [lent, back])).toBe('HAS_REPAYMENTS');
    expect(deleteProblem(back, [lent, back])).toBeNull();
    expect(deleteProblem(lent, [lent, back, record('3', 'lent', 400)])).toBeNull();
    // The other direction does not matter.
    expect(deleteProblem(lent, [lent, record('4', 'borrowed', 50), record('5', 'repaid_by_me', 50)])).toBeNull();
  });

  it('sends a shop-credit purchase to its entry', () => {
    const credit = record('1', 'shop_credit', 1000, 'tx');
    expect(deleteProblem(credit, [credit])).toBe('FROM_ENTRY');
  });
});
