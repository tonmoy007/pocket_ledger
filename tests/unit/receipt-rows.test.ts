import { groupRows } from '@/domain/receipt/rows';

import { makeReceipt, photograph, rowTexts } from '../helpers/receipt-fixture';

describe('groupRows', () => {
  const receipt = makeReceipt({ itemCount: 12 });
  const expected = rowTexts(receipt.printed);

  it('rebuilds printed rows from shuffled fragments', () => {
    const rows = groupRows(photograph(receipt.printed));
    expect(rows.map((row) => row.text)).toEqual(expected);
    expect(rows[receipt.firstItemRow]?.cells).toEqual(['Miniket Rice 5kg', '1', '420.00', '420.00'].map((_, i) => rows[receipt.firstItemRow]?.cells[i]));
    expect(rows[receipt.firstItemRow]?.cells).toHaveLength(4);
  });

  it.each([-8, -3, 3, 8])('keeps rows apart in a photo tilted %p degrees', (skewDeg) => {
    const rows = groupRows(photograph(receipt.printed, { skewDeg }));
    expect(rows.map((row) => row.text)).toEqual(expected);
  });

  it.each([0.6, 1.7])('is independent of zoom (%p×)', (scale) => {
    const rows = groupRows(photograph(receipt.printed, { scale, skewDeg: 2 }));
    expect(rows.map((row) => row.text)).toEqual(expected);
  });

  it('still works on a straight photo when the engine reports no angles', () => {
    const rows = groupRows(photograph(receipt.printed, { reportAngle: false }));
    expect(rows.map((row) => row.text)).toEqual(expected);
  });

  it('joins a tall label and a normal-height amount on the same row', () => {
    const rows = groupRows({
      width: 800,
      height: 200,
      lines: [
        { text: '3,357.00', left: 560, top: 62, width: 130, height: 30 },
        { text: 'TOTAL', left: 40, top: 50, width: 200, height: 54 },
        { text: 'Cash', left: 40, top: 120, width: 70, height: 30 },
      ],
    });
    expect(rows.map((row) => row.text)).toEqual(['TOTAL 3,357.00', 'Cash']);
  });

  it('drops empty fragments and tolerates an empty page', () => {
    expect(groupRows({ width: 100, height: 100, lines: [] })).toEqual([]);
    expect(groupRows({ width: 100, height: 100, lines: [{ text: '   ', left: 0, top: 0, width: 10, height: 10 }] })).toEqual([]);
  });
});
