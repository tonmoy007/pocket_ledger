import { parseReceipt } from '@/domain/receipt/parse-receipt';
import { addFrame, keptFrameIds, startScanSession, toCandidate } from '@/domain/receipt/scan-session';
import { misreadLetters, stitchRows } from '@/domain/receipt/stitch';
import type { OcrPage, ReceiptRow } from '@/domain/receipt/types';

import { makeReceipt, photograph, rowTexts } from '../helpers/receipt-fixture';

const TODAY = '2026-12-27';
const printed = makeReceipt({ itemCount: 45 }).printed;
const all = rowTexts(printed);
const last = printed.length;

/** The same photo with one printed row's name read as rubbish, as happens to a cut or blurred row. */
function garble(page: OcrPage, printedName: string): OcrPage {
  return { ...page, lines: page.lines.map((line) => (line.text.startsWith(printedName) ? { ...line, text: '3201šęŘŚ' } : line)) };
}
const nameAt = (index: number) => printed[index]?.[0]?.text ?? '';
const asRows = (lines: readonly string[]): ReceiptRow[] => lines.map((text) => ({ cells: [text], text }));

describe('rows read badly on one photo', () => {
  it('counts only letters that a receipt does not print', () => {
    expect(misreadLetters('Fresh Milk 1L')).toBe(0);
    expect(misreadLetters('চাল 5kg')).toBe(0);
    expect(misreadLetters('3201šęŘŚ')).toBe(4);
  });

  it('takes the clean reading of a shared row, whichever photo has it', () => {
    const rows = asRows(all.slice(0, 24));
    const bad = (index: number, list: ReceiptRow[]) => list.map((row, at) => (at === index ? { cells: ['šęŘŚ'], text: 'šęŘŚ' } : row));
    // Rows 14 to 19 are on both photos: row 14 is normally taken from the upper one, 19 from the lower.
    const upperBad = stitchRows([bad(14, rows.slice(0, 20)), rows.slice(14)]);
    const lowerBad = stitchRows([rows.slice(0, 20), bad(5, rows.slice(14))]);
    expect(upperBad.rows.map((row) => row.text)).toEqual(all.slice(0, 24));
    expect(lowerBad.rows.map((row) => row.text)).toEqual(all.slice(0, 24));
  });

  it('repairs a garbled row from a later photo that adds nothing else', () => {
    const first = addFrame(startScanSession(TODAY), 'a', garble(photograph(printed, { from: 0, to: 20 }), nameAt(15)));
    expect(misreadLetters(first.rows.map((row) => row.text).join(' '))).toBeGreaterThan(0);
    const again = addFrame(first, 'b', photograph(printed, { from: 0, to: 20 }));
    expect(again.verdict).toBe('nothing_new');
    expect(again.rows.map((row) => row.text)).toEqual(all.slice(0, 20));
    expect(keptFrameIds(again)).toEqual(['a']);
    // The clean text came from a photo that was not kept; its place is found on the one that was.
    expect(toCandidate(again).rows[15]?.origin?.part).toBe(0);
  });
});

describe('the place of a line on its photo', () => {
  it('is known for every row, also when its photo was not kept', () => {
    let state = startScanSession(TODAY);
    for (let from = 0; ; from += 3) {
      const to = Math.min(last, from + 20);
      state = addFrame(state, `f${from}`, photograph(printed, { from, to }));
      if (to === last) break;
    }
    const kept = new Set(state.frames.map((frame) => frame.seq));
    expect(state.rows.some((row) => row.origin && !kept.has(row.origin.part))).toBe(true);

    const { rows } = toCandidate(state);
    expect(rows.map((row) => row.text)).toEqual(all);
    rows.forEach((row, index) => {
      const frame = state.frames[row.origin?.part ?? -1];
      expect(frame).toBeDefined();
      const own = frame?.reading.rows.find((other) => other.origin?.box.top === row.origin?.box.top);
      expect(own?.text).toBe(all[index]);
    });
  });
});

describe('a row that resembles nothing on the kept photos', () => {
  it('keeps its text and gets no place, instead of those of another line', () => {
    const state = addFrame(startScanSession(TODAY), 'a', photograph(printed, { from: 0, to: 20 }));
    const odd = { ...state.rows[10]!, text: 'šęŘŚ ÍŚš 7.77', cells: ['šęŘŚ ÍŚš', '7.77'], origin: { ...state.rows[10]!.origin!, part: 99 } };
    const { rows } = toCandidate({ ...state, rows: state.rows.map((row, index) => (index === 10 ? odd : row)) });
    expect(rows[10]).toEqual({ text: odd.text, cells: odd.cells });
  });
});

describe('two readings whose numbers differ', () => {
  const good = 'Berry Hand Wash 1.0000 380.00 0.00 380.00';
  const bad = 'Berry Hand Wash 1.0000 380.00 0.00 360.00';
  const above = ['Rice Miniket 5kg 1.0000 420.00 0.00 420.00', 'Fresh Milk 1L 2.0000 95.00 0.00 190.00'];
  const below = ['Red Lentil 1kg 1.0000 135.00 0.00 135.00', 'Farm Eggs 12pcs 1.0000 150.00 0.00 150.00'];

  it.each([[bad, good], [good, bad], ['Berry Hand Wash 1.0000 380.00 0.00', good]])('keeps the one that quantity × price proves: %s and %s', (first, second) => {
    const { rows } = stitchRows([asRows([...above, first, ...below]), asRows([...above, second, ...below, 'Total 1,275.00'])]);
    expect(rows.map((row) => row.text)).toEqual([...above, good, ...below, 'Total 1,275.00']);
  });

  it('keeps a discounted amount as proven', () => {
    const { rows } = stitchRows([asRows([...above, 'Atta 2kg 2.0000 75.00 14.00 136.00']), asRows([...above, 'Atta 2kg 2.0000 75.00 14.00 186.00', ...below])]);
    expect(rows[2]?.text).toBe('Atta 2kg 2.0000 75.00 14.00 136.00');
  });
});

describe('lines with a garbled name', () => {
  const read = (line: string) =>
    parseReceipt(asRows(['GREEN BASKET', 'Item Qty Price Disc Amount', 'Fresh Tea 400gm 1.0000 250.00 0.00 250.00', line, 'Sub Total: 530.00', 'Net Payable: 530.00']), { today: TODAY }).items[1];

  it('are marked for checking although their numbers add up', () => {
    expect(read('3201šęŘŚ 12 11.00 0.00 132.00')).toMatchObject({ quantity: 12, unitPriceMinor: 1_100, totalMinor: 13_200, needsReview: true });
    expect(read('Nescafé Classic 100g 1.0000 280.00 0.00 280.00')).toMatchObject({ needsReview: false });
  });

  it('keep a quantity whose decimal point was lost out of the name', () => {
    expect(read('Farm Eggs 10000 280.00 0.00 280.00')).toMatchObject({ name: 'Farm Eggs', quantity: 1, unitPriceMinor: 28_000, totalMinor: 28_000 });
    expect(read('Farm Eggs 25000 112.00 280.00')).toMatchObject({ name: 'Farm Eggs', quantity: 2.5, unitPriceMinor: 11_200 });
    // Not the product of the numbers beside it, so it is no quantity.
    expect(read('Farm Eggs 10000 270.00 0.00 280.00')?.quantity).not.toBe(1);
  });
});
