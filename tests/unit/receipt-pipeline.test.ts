import { buildReceiptCandidate } from '@/domain/receipt/build-candidate';
import { reconcileReceipt } from '@/domain/receipt/reconcile';
import type { ParsedReceipt } from '@/domain/receipt/types';

import { makeReceipt, photograph } from '../helpers/receipt-fixture';

const TODAY = '2026-12-08';

function reconcile(parsed: ParsedReceipt) {
  return reconcileReceipt({
    itemTotalsMinor: parsed.items.map((item) => item.totalMinor),
    subtotalMinor: parsed.subtotalMinor,
    taxMinor: parsed.taxMinor,
    discountMinor: parsed.discountMinor,
    roundingMinor: parsed.roundingMinor,
    totalMinor: parsed.totalMinor,
  });
}

describe('long receipt, photographed in parts', () => {
  const receipt = makeReceipt({ itemCount: 45 });
  const rows = receipt.printed;

  it('gives the same result from one photo and from four overlapping photos', () => {
    const whole = buildReceiptCandidate([photograph(rows)], TODAY);
    const parts = buildReceiptCandidate(
      [
        photograph(rows, { from: 0, to: 20, skewDeg: 2, scale: 1.1 }),
        photograph(rows, { from: 17, to: 36, skewDeg: -4, scale: 0.9 }),
        photograph(rows, { from: 33, to: 50, skewDeg: 5, scale: 1.3 }),
        photograph(rows, { from: 46, skewDeg: -1, scale: 1 }),
      ],
      TODAY,
    );

    expect(parts.partCount).toBe(4);
    expect(parts.joins.map((join) => join.status)).toEqual(['matched', 'matched', 'matched']);
    expect(parts.rawText).toBe(whole.rawText);
    expect(parts.parsed).toEqual(whole.parsed);
    expect(parts.parsed.items).toHaveLength(45);
    expect(parts.parsed.totalMinor).toBe(receipt.totalMinor);
    expect(reconcile(parts.parsed).status).toBe('matched');
  });

  it('reads a 45-item two-line receipt (over 100 printed rows) from six photos', () => {
    const long = makeReceipt({ itemCount: 45, layout: 'two-line', tax: 'included' });
    const cuts = [0, 22, 42, 60, 78, 94];
    const pages = cuts.map((from, index) =>
      photograph(long.printed, { from: Math.max(0, from - 4), to: cuts[index + 1], skewDeg: index % 2 === 0 ? 3 : -3 }),
    );
    const candidate = buildReceiptCandidate(pages, TODAY);
    expect(candidate.rows).toHaveLength(long.printed.length);
    expect(candidate.parsed.items).toHaveLength(45);
    expect(candidate.parsed.totalMinor).toBe(long.totalMinor);
    expect(reconcile(candidate.parsed)).toMatchObject({ status: 'matched', total: { rule: 'tax_included' } });
  });

  it('flags the missing lines when the photos leave a gap', () => {
    const candidate = buildReceiptCandidate([photograph(rows, { from: 0, to: 20 }), photograph(rows, { from: 24 })], TODAY);
    const missing = receipt.items.slice(20 - receipt.firstItemRow, 24 - receipt.firstItemRow);
    const missingMinor = missing.reduce((sum, item) => sum + item.totalMinor, 0);

    expect(candidate.joins).toEqual([{ upperPart: 1, lowerPart: 2, status: 'no_overlap', overlapRows: 0 }]);
    expect(candidate.parsed.items).toHaveLength(41);
    const result = reconcile(candidate.parsed);
    expect(result.status).toBe('mismatch');
    expect(result.items).toEqual({ status: 'mismatch', differenceMinor: -missingMinor });
    // The printed total is passed through untouched.
    expect(candidate.parsed.totalMinor).toBe(receipt.totalMinor);
  });

  it('flags the doubled line when the photos share only one row', () => {
    const candidate = buildReceiptCandidate([photograph(rows, { from: 0, to: 21 }), photograph(rows, { from: 20 })], TODAY);
    const doubled = receipt.items[20 - receipt.firstItemRow];

    expect(candidate.joins[0]?.status).toBe('no_overlap');
    expect(candidate.parsed.items).toHaveLength(46);
    expect(reconcile(candidate.parsed).items).toEqual({ status: 'mismatch', differenceMinor: doubled?.totalMinor });
  });

  it('is incomplete, not wrong, when the bottom of the receipt was never photographed', () => {
    const candidate = buildReceiptCandidate([photograph(rows, { from: 0, to: 20 }), photograph(rows, { from: 17, to: 40 })], TODAY);
    expect(candidate.parsed.totalMinor).toBeNull();
    expect(candidate.parsed.items).toHaveLength(40 - receipt.firstItemRow);
    expect(reconcile(candidate.parsed).status).toBe('incomplete');
  });

  it('returns an empty candidate when nothing was recognized', () => {
    const candidate = buildReceiptCandidate([{ width: 1000, height: 1400, lines: [] }], TODAY);
    expect(candidate.rows).toEqual([]);
    expect(candidate.parsed.items).toEqual([]);
    expect(candidate.rawText).toBe('');
  });
});
