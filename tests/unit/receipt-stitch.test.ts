import { orderParts, rowSimilarity, stitchRows } from '@/domain/receipt/stitch';
import type { ReceiptRow } from '@/domain/receipt/types';

import { makeReceipt, rowTexts } from '../helpers/receipt-fixture';

const toRows = (texts: readonly string[]): ReceiptRow[] => texts.map((text) => ({ text, cells: [text] }));
const texts = (rows: readonly ReceiptRow[]) => rows.map((row) => row.text);

describe('rowSimilarity', () => {
  it('ignores case, spacing and punctuation', () => {
    expect(rowSimilarity('Fresh Milk 1L  2  95.00  190.00', 'FRESH MILK 1L 2 95.00 190.00')).toBe(1);
  });

  it('tolerates a misread character but not a different row', () => {
    expect(rowSimilarity('Fresh Milk 1L 2 95.00 190.00', 'Fresh Mi1k 1L 2 95.00 190.00')).toBeGreaterThan(0.9);
    expect(rowSimilarity('Fresh Milk 1L 2 95.00 190.00', 'Brown Sugar 1kg 1 135.00 135.00')).toBeLessThan(0.6);
  });

  it('gives nothing for empty rows', () => {
    expect(rowSimilarity('----', '====')).toBe(0);
  });
});

describe('stitchRows', () => {
  const receipt = makeReceipt({ itemCount: 45 });
  const all = rowTexts(receipt.printed);

  it('returns a single part unchanged', () => {
    const result = stitchRows([toRows(all)]);
    expect(texts(result.rows)).toEqual(all);
    expect(result.joins).toEqual([]);
  });

  it('rebuilds a long receipt from three overlapping parts', () => {
    const parts = [all.slice(0, 22), all.slice(19, 42), all.slice(38)];
    const result = stitchRows(parts.map(toRows));
    expect(texts(result.rows)).toEqual(all);
    expect(result.joins).toEqual([
      { upperPart: 1, lowerPart: 2, status: 'matched', overlapRows: 3 },
      { upperPart: 2, lowerPart: 3, status: 'matched', overlapRows: 4 },
    ]);
  });

  it('handles a different overlap at every join, up to eight parts', () => {
    const cuts = [0, 12, 19, 26, 33, 40, 47, 53];
    const overlaps = [0, 2, 5, 3, 8, 2, 4, 6];
    const parts = cuts.map((cut, index) => all.slice(cut - (overlaps[index] ?? 0), cuts[index + 1] ?? all.length));
    const result = stitchRows(parts.map(toRows));
    expect(texts(result.rows)).toEqual(all);
    expect(result.joins.every((join) => join.status === 'matched')).toBe(true);
  });

  it('matches overlapping rows that were read slightly differently in each photo', () => {
    const upper = all.slice(0, 22);
    const lower = [...all.slice(19, 40)];
    lower[0] = (lower[0] ?? '').replace('0', 'O');
    lower[1] = (lower[1] ?? '').toUpperCase();
    const result = stitchRows([toRows(upper), toRows(lower)]);
    expect(result.joins[0]).toMatchObject({ status: 'matched', overlapRows: 3 });
    expect(result.rows).toHaveLength(40);
  });

  it('survives a cut-off first row of the lower photo', () => {
    const upper = all.slice(0, 22);
    const lower = ['~~ r1 ~', ...all.slice(20, 40)];
    const result = stitchRows([toRows(upper), toRows(lower)]);
    expect(result.joins[0]).toMatchObject({ status: 'matched', overlapRows: 3 });
    expect(texts(result.rows)).toEqual(all.slice(0, 40));
  });

  it('reports parts that do not overlap and keeps every row', () => {
    const result = stitchRows([toRows(all.slice(0, 20)), toRows(all.slice(24, 40))]);
    expect(result.joins).toEqual([{ upperPart: 1, lowerPart: 2, status: 'no_overlap', overlapRows: 0 }]);
    expect(result.rows).toHaveLength(36);
  });

  it('does not trust a single shared row', () => {
    const result = stitchRows([toRows(all.slice(0, 21)), toRows(all.slice(20, 40))]);
    expect(result.joins[0]?.status).toBe('no_overlap');
    expect(result.rows).toHaveLength(41);
  });

  it('does not trust an overlap of one text row and a separator', () => {
    // Rows 7 and 8 are the table header and the rule under it.
    const result = stitchRows([toRows(all.slice(0, 9)), toRows(all.slice(7, 20))]);
    expect(result.joins[0]?.status).toBe('no_overlap');
    expect(result.rows).toHaveLength(22);
  });

  it('does not treat repeated separators as an overlap', () => {
    const upper = ['Rice 1 420.00 420.00', '----------', '----------'];
    const lower = ['----------', '----------', 'Sub Total 420.00'];
    const result = stitchRows([toRows(upper), toRows(lower)]);
    expect(result.joins[0]?.status).toBe('no_overlap');
    expect(result.rows).toHaveLength(6);
  });

  it('keeps both copies of an item that was bought twice in a row', () => {
    const rows = ['Header A', 'Milk 1L 1 95.00 95.00', 'Milk 1L 1 95.00 95.00', 'Bread 1 60.00 60.00', 'Butter 1 240.00 240.00', 'Total 490.00'];
    const result = stitchRows([toRows(rows.slice(0, 4)), toRows(rows.slice(2))]);
    expect(texts(result.rows)).toEqual(rows);
  });

  it('ignores a photo that shows nothing new', () => {
    const result = stitchRows([toRows(all.slice(0, 30)), toRows(all.slice(10, 20))]);
    expect(result.joins[0]?.status).toBe('contained');
    expect(texts(result.rows)).toEqual(all.slice(0, 30));
  });

  it('handles empty input and empty parts', () => {
    expect(stitchRows([])).toEqual({ rows: [], joins: [] });
    const result = stitchRows([toRows(all.slice(0, 5)), []]);
    expect(result.rows).toHaveLength(5);
    expect(result.joins[0]?.status).toBe('no_overlap');
  });
});

describe('orderParts', () => {
  const receipt = makeReceipt({ itemCount: 45 });
  const all = rowTexts(receipt.printed);
  const parts = [all.slice(0, 16), all.slice(13, 30), all.slice(27, 44), all.slice(41)].map(toRows);

  it.each([
    [[0, 1, 2, 3]],
    [[3, 2, 1, 0]],
    [[2, 0, 3, 1]],
    [[1, 3, 0, 2]],
  ])('finds the top-to-bottom order of photos given as %p', (given) => {
    const shuffled = given.map((index) => parts[index] ?? []);
    const order = orderParts(shuffled);
    expect(order.map((index) => given[index])).toEqual([0, 1, 2, 3]);
    expect(texts(stitchRows(order.map((index) => shuffled[index] ?? [])).rows)).toEqual(all);
  });

  it('keeps the given order for photos that share nothing', () => {
    const separate = [all.slice(0, 10), all.slice(14, 24), all.slice(28, 38)].map(toRows);
    expect(orderParts(separate)).toEqual([0, 1, 2]);
  });

  it('chains what overlaps and leaves the rest where it was', () => {
    const mixed = [all.slice(30, 40), all.slice(13, 22), all.slice(0, 16)].map(toRows);
    expect(orderParts(mixed)).toEqual([0, 2, 1]);
  });

  it('handles no photos and a single photo', () => {
    expect(orderParts([])).toEqual([]);
    expect(orderParts([toRows(all)])).toEqual([0]);
  });
});
