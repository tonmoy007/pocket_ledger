import * as view from '@/domain/receipt-link/receipt-view';
import { candidateWindow, rankCandidates } from '@/domain/receipt-link/candidates';
import { compareAttach, DEFAULT_ATTACH_CHOICE, entryChangesFor } from '@/domain/receipt-link/compare';
import { canTakeReceipt, checkReceiptLinks, coveredMinor, remainingMinor } from '@/domain/receipt-link/link-rules';

describe('receipt link rules (D-91 to D-93)', () => {
  it('covers the whole receipt without an amount, else the amount', () => {
    expect(coveredMinor({ amountMinor: null }, 50000)).toBe(50000);
    expect(coveredMinor({ amountMinor: 12000 }, 50000)).toBe(12000);
    expect(coveredMinor({ amountMinor: null }, null)).toBe(0);
  });

  it('lets only live expenses that are not Pocket Check entries take receipts', () => {
    expect(canTakeReceipt({ type: 'expense', source: 'manual' })).toBe(true);
    expect(canTakeReceipt({ type: 'expense', source: 'receipt' })).toBe(true);
    expect(canTakeReceipt({ type: 'expense', source: 'recurring' })).toBe(true);
    expect(canTakeReceipt({ type: 'expense', source: 'reconcile' })).toBe(false);
    expect(canTakeReceipt({ type: 'income', source: 'manual' })).toBe(false);
    expect(canTakeReceipt({ type: 'expense', source: 'manual', deletedAt: '2026-12-10T00:00:00.000Z' })).toBe(false);
  });

  it('never lets links cover more than the total, and keeps "whole" for a single link', () => {
    expect(checkReceiptLinks(1000, [null])).toBeNull();
    expect(checkReceiptLinks(1000, [600, 400])).toBeNull();
    expect(checkReceiptLinks(1000, [600, 401])).toBe('OVER_TOTAL');
    expect(checkReceiptLinks(1000, [null, 1])).toBe('WHOLE_WITH_OTHERS');
    expect(checkReceiptLinks(null, [5, 7])).toBeNull();
    expect(checkReceiptLinks(1000, Array.from({ length: 11 }, () => 1))).toBe('TOO_MANY_ENTRIES');
    expect(remainingMinor(1000, [600])).toBe(400);
    expect(remainingMinor(1000, [null])).toBe(0);
  });
});

describe('"Already logged this?" candidates (D-94)', () => {
  const receipt = { receiptDate: '2026-12-08', totalMinor: 100000, merchantKey: 'agora' };
  const entry = (id: string, amountMinor: number, transactionDate: string, merchantKey: string | null = null) => ({
    id,
    amountMinor,
    transactionDate,
    merchantKey,
  });

  it('searches two days either side', () => {
    expect(candidateWindow('2026-12-01')).toEqual({ from: '2026-11-29', to: '2026-12-03' });
  });

  it('keeps entries within 15% or at the same shop, exact first, at most three', () => {
    const ranked = rankCandidates(receipt, [
      entry('far-date', 100000, '2026-12-11'),
      entry('too-different', 80000, '2026-12-08'),
      entry('edge-15', 115000, '2026-12-08'),
      entry('just-over', 115001, '2026-12-08'),
      entry('same-shop', 30000, '2026-12-07', 'agora'),
      entry('exact', 100000, '2026-12-08'),
      entry('close', 98000, '2026-12-09'),
    ]);
    expect(ranked.map((candidate) => candidate.entry.id)).toEqual(['exact', 'same-shop', 'close']);
    expect(ranked[0]).toMatchObject({ exact: true, sameShop: false });
    expect(ranked[1]).toMatchObject({ exact: false, sameShop: true });
  });

  it('finds nothing in an empty ledger', () => {
    expect(rankCandidates(receipt, [])).toEqual([]);
  });
});

describe('"Which is right?" comparison (D-95)', () => {
  it('compares the amount always and the date only for the first receipt', () => {
    const first = compareAttach({
      entryAmountMinor: 90000,
      entryDate: '2026-12-07',
      coveredBeforeMinor: 0,
      newCoveredMinor: 100000,
      receiptDate: '2026-12-08',
      firstReceipt: true,
    });
    expect(first).toEqual({ coveredAfterMinor: 100000, amountDiffers: true, dateDiffers: true });
    expect(entryChangesFor(first, DEFAULT_ATTACH_CHOICE, '2026-12-08')).toEqual({ amountMinor: 100000, transactionDate: '2026-12-08' });
    expect(entryChangesFor(first, { amount: 'entry', date: 'entry' }, '2026-12-08')).toEqual({});

    const second = compareAttach({
      entryAmountMinor: 150000,
      entryDate: '2026-12-07',
      coveredBeforeMinor: 100000,
      newCoveredMinor: 50000,
      receiptDate: '2026-12-01',
      firstReceipt: false,
    });
    expect(second).toEqual({ coveredAfterMinor: 150000, amountDiffers: false, dateDiffers: false });
    expect(entryChangesFor(second, DEFAULT_ATTACH_CHOICE, '2026-12-01')).toEqual({});
  });
});

describe('receipt screen view (Flow D, D-100, D-101)', () => {
  it('stacks photos at one width with a seam gap, and places a line on its photo', () => {
    const layout = view.stitchLayout(
      [
        { partNo: 2, path: 'b', width: 1000, height: 1500 },
        { partNo: 1, path: 'a', width: 1000, height: 2000 },
      ],
      200,
    );
    expect(layout.parts).toEqual([
      { partNo: 1, top: 0, height: 400 },
      { partNo: 2, top: 400 + view.SEAM_GAP, height: 300 },
    ]);
    expect(layout.height).toBe(700 + view.SEAM_GAP);
    expect(view.highlightRect(layout.parts, 200, { sourcePart: 2, sourceBox: { left: 0.1, top: 0.5, right: 0.9, bottom: 0.6 } })).toEqual({
      left: 20,
      top: 400 + view.SEAM_GAP + 150,
      width: 160,
      height: expect.closeTo(30, 6),
    });
    expect(view.highlightRect(layout.parts, 200, { sourcePart: null, sourceBox: null })).toBeNull();
    expect(view.highlightRect(layout.parts, 200, { sourcePart: 5, sourceBox: { left: 0, top: 0, right: 1, bottom: 1 } })).toBeNull();
  });

  it('sums lines per line category, largest first, unsorted last, nothing at or below zero', () => {
    expect(
      view.itemCategoryShares([
        { categoryId: 'a', totalMinor: 100 },
        { categoryId: null, totalMinor: 500 },
        { categoryId: 'b', totalMinor: 300 },
        { categoryId: 'a', totalMinor: -20 },
        { categoryId: 'c', totalMinor: -50 },
      ]),
    ).toEqual([
      { categoryId: 'b', totalMinor: 300, lines: 1 },
      { categoryId: 'a', totalMinor: 80, lines: 2 },
      { categoryId: null, totalMinor: 500, lines: 1 },
    ]);
  });

  it('fills six months back across a year end', () => {
    const series = view.monthSeries([{ month: '2026-11', expenseMinor: 500, visits: 2 }], '2027-02-10', 6);
    expect(series.map((row) => row.month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
    expect(series[2]).toEqual({ month: '2026-11', expenseMinor: 500, visits: 2 });
  });
});
