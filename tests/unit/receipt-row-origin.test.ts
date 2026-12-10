import { buildReceiptCandidate } from '@/domain/receipt/build-candidate';
import { looksLikeOtherScript, parseReceipt } from '@/domain/receipt/parse-receipt';
import { groupRows } from '@/domain/receipt/rows';
import { addFrame, keptFrameIds, startScanSession, toCandidate } from '@/domain/receipt/scan-session';
import type { ReceiptRow } from '@/domain/receipt/types';

import { makeReceipt, photograph } from '../helpers/receipt-fixture';

const TODAY = '2026-12-08';
const toRows = (texts: readonly string[]): ReceiptRow[] => texts.map((text) => ({ text, cells: [text] }));

describe('where each row was read', () => {
  it('keeps the box of every row on its photo', () => {
    const rows = groupRows(
      {
        width: 400,
        height: 200,
        lines: [
          { text: 'Rice 5kg', left: 10, top: 50, width: 120, height: 20 },
          { text: '420.00', left: 300, top: 52, width: 80, height: 18 },
          { text: 'Total 420.00', left: 10, top: 100, width: 370, height: 20 },
        ],
      },
      3,
    );
    expect(rows[0]).toMatchObject({ text: 'Rice 5kg 420.00', origin: { part: 3, box: { left: 10, top: 50, right: 380, bottom: 70 } } });
    expect(rows[1]?.origin?.box).toEqual({ left: 10, top: 100, right: 380, bottom: 120 });
  });

  it('numbers the photos in the order they are kept, even when a gallery selection is reordered', () => {
    const printed = makeReceipt({ itemCount: 20 }).printed;
    const top = photograph(printed, { from: 0, to: 18 });
    const bottom = photograph(printed, { from: 15 });
    const candidate = buildReceiptCandidate([bottom, top], TODAY, { reorder: true });

    expect(candidate.partOrder).toEqual([1, 0]);
    expect(candidate.rows[0]?.origin?.part).toBe(0);
    expect(candidate.rows[candidate.rows.length - 1]?.origin?.part).toBe(1);
  });

  it('points each item at the rows it was read from', () => {
    const parsed = parseReceipt(toRows(['SHOP', 'Rice 5kg 1 420.00 420.00', 'Dal', '2 120.00 240.00', 'Total 660.00']), { today: TODAY });
    expect(parsed.items.map((item) => item.name)).toEqual(['Rice 5kg', 'Dal']);
    expect(parsed.itemRows).toEqual([[1], [2, 3]]);
  });

  it('turns live frame numbers into kept photo positions and forgets rows from dropped frames', () => {
    const printed = makeReceipt({ itemCount: 45 }).printed;
    let state = startScanSession(TODAY);
    for (let start = 0, n = 0; start < printed.length; start += 4, n += 1) {
      state = addFrame(state, `f${n}`, photograph(printed, { from: start, to: Math.min(printed.length, start + 20) }));
    }
    const candidate = toCandidate(state);
    const kept = keptFrameIds(state).length;
    const parts = candidate.rows.flatMap((row) => (row.origin ? [row.origin.part] : []));

    expect(kept).toBeLessThan(state.framesRead);
    expect(parts.every((part) => part >= 0 && part < kept)).toBe(true);
    expect(parts.length).toBeGreaterThan(0);
  });
});

describe('lines that look like another script read as Latin', () => {
  it.each([
    ['ডাল মসুর', true],
    ['Trgnkch Bhgt', true],
    ['S/IG ar|T Ok/rT', true],
    ['Miniket Rice 5kg', false],
    ['Pran Mngo Jce', false],
    ['Dettol 1L', false],
    ['TRY', false],
  ])('%s → %s', (name, expected) => {
    expect(looksLikeOtherScript(name)).toBe(expected);
  });

  it('marks such items for review and counts them, keeping the amount as read', () => {
    const parsed = parseReceipt(toRows(['SHOP', 'Trgnkch Bhgt 1 120.00 120.00', 'Rice 5kg 1 420.00 420.00', 'Total 540.00']), {
      today: TODAY,
    });
    expect(parsed.otherScriptRows).toBe(1);
    expect(parsed.items[0]).toMatchObject({ totalMinor: 12000, needsReview: true });
    expect(parsed.items[1]?.needsReview).toBe(false);
  });

  it('reads Bangla digits in amounts', () => {
    const parsed = parseReceipt(toRows(['SHOP', 'Rice 5kg ১ ৪২০.০০ ৪২০.০০', 'Total ৪২০.০০']), { today: TODAY });
    expect(parsed.items[0]).toMatchObject({ quantity: 1, totalMinor: 42000 });
    expect(parsed.totalMinor).toBe(42000);
  });
});
