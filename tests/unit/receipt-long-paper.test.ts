import { toOcrPage } from '@/ai/receipt/vision-page';
import { buildReceiptCandidate } from '@/domain/receipt/build-candidate';
import { tiltAlong } from '@/domain/receipt/page-angle';
import { parseReceipt } from '@/domain/receipt/parse-receipt';
import { stripAround } from '@/domain/receipt/photo-crop';
import { groupRows } from '@/domain/receipt/rows';
import { findAlignment, joinRows, stitchRows } from '@/domain/receipt/stitch';
import type { ReceiptRow } from '@/domain/receipt/types';

import { codedReceipt, longReceipt, photographPaper, randomFrom } from '../helpers/paper-fixture';
import { rowTexts, type PrintedRow } from '../helpers/receipt-fixture';

const TODAY = '2026-12-27';
const ITEMS = 39;
const oneRow = longReceipt(ITEMS);
const threeRows = codedReceipt(ITEMS);
const toRows = (lines: readonly string[]): ReceiptRow[] => lines.map((text) => ({ cells: [text], text }));

type Tilt = (place: number) => number;
const read = (printed: readonly PrintedRow[], cuts: readonly (readonly [number, number])[], tilt: Tilt, misread = 0, seed = 1) => {
  const random = randomFrom(seed * 7919);
  return cuts.map(([from, to]) => toOcrPage(photographPaper(printed, { from, to, tilt, misread, random })));
};

describe('paper that is not flat', () => {
  it.each<[string, Tilt]>([
    ['bends 4° from top to bottom', (place) => -2 + 4 * place],
    ['bends 7° from top to bottom', (place) => 7 * place],
    ['bends 7° the other way', (place) => 3.5 - 7 * place],
    ['bends 10° from top to bottom', (place) => -5 + 10 * place],
    ['bends only near the end', (place) => 6 * place * place],
  ])('keeps every price beside its item when the paper %s', (_, tilt) => {
    const [page] = read(oneRow, [[0, 24]], tilt);
    expect(groupRows(page!).map((row) => row.text)).toEqual(rowTexts(oneRow).slice(0, 24));
  });

  it('finds the tilt at each height', () => {
    const page = photographPaper(oneRow, { from: 0, to: 24, tilt: (place) => 7 * place, random: randomFrom(3) });
    const tiltAt = tiltAlong(page.lines, page.width);
    for (const row of [0, 6, 12, 18, 23]) expect(Math.abs(tiltAt(93 + row * 40) - (7 * row) / 23)).toBeLessThan(0.4);
  });

  it('uses one tilt for flat paper and for a photo with little text', () => {
    const flat = photographPaper(oneRow, { from: 0, to: 24, tilt: () => 3, random: randomFrom(3) });
    const tiltAt = tiltAlong(flat.lines, flat.width);
    expect(tiltAt(100)).toBe(tiltAt(900));
    const few = tiltAlong(flat.lines.slice(0, 5), flat.width);
    expect(few(0)).toBe(few(900));
  });
});

describe('joining photos of a long receipt', () => {
  const total = oneRow.length;
  const cuts = [[0, 16], [11, 26], [20, 36], [31, total]] as const;

  it.each([0, 0.05, 0.1, 0.15])('joins four curved photos with %p of the characters misread', (misread) => {
    for (let seed = 1; seed <= 5; seed++) {
      const candidate = buildReceiptCandidate(read(oneRow, cuts, (place) => 7 * place, misread, seed), TODAY);
      expect(candidate.joins.map((join) => join.status)).toEqual(['matched', 'matched', 'matched']);
      expect(candidate.rows).toHaveLength(total);
    }
  });

  it('joins photos of a receipt with three rows per item', () => {
    const rows = threeRows.length;
    const pages = read(threeRows, [[0, 28], [22, 50], [44, 72], [67, 95], [88, rows]], (place) => 7 * place - 2, 0.1);
    const candidate = buildReceiptCandidate(pages, TODAY);
    expect(candidate.joins.every((join) => join.status === 'matched')).toBe(true);
    expect(candidate.rows).toHaveLength(rows);
    expect(candidate.parsed.items).toHaveLength(ITEMS);
  });

  it('joins a photo that repeats almost all of the one before it', () => {
    const candidate = buildReceiptCandidate(read(oneRow, [[0, 40], [2, total]], () => 1), TODAY);
    expect(candidate.joins).toEqual([{ upperPart: 1, lowerPart: 2, status: 'matched', overlapRows: 38 }]);
    expect(candidate.parsed.items).toHaveLength(ITEMS);
  });

  it.each([28, 29, 30, 31, 33])('does not join photos that share nothing, although items look alike (next starts at row %p)', (from) => {
    for (let seed = 1; seed <= 5; seed++) {
      const candidate = buildReceiptCandidate(read(threeRows, [[3, 28], [from, from + 28]], () => 0, 0.1, seed), TODAY);
      expect(candidate.joins[0]?.status).toBe('no_overlap');
    }
  });

  it('steps over a row that one photo split in two, and a row it missed', () => {
    const all = rowTexts(oneRow);
    const [name, ...numbers] = (all[17] ?? '').split(/(?<=[a-z\d]) (?=\d+\.\d{4})/);
    const split = [...all.slice(12, 17), name ?? '', numbers.join(' '), ...all.slice(18, 30)];
    expect(stitchRows([toRows(all.slice(0, 22)), toRows(split)]).rows.map((row) => row.text)).toEqual(all.slice(0, 30));

    const missed = [...all.slice(12, 17), ...all.slice(18, 30)];
    expect(stitchRows([toRows(all.slice(0, 22)), toRows(missed)]).rows.map((row) => row.text)).toEqual(all.slice(0, 30));
  });

  it('keeps a row that only the lower photo has', () => {
    const all = toRows(rowTexts(oneRow));
    const upper = [...all.slice(0, 15), ...all.slice(16, 22)];
    const lower = all.slice(10, 30);
    const alignment = findAlignment(upper, lower);
    expect(alignment && joinRows(upper, lower, alignment).map((row) => row.text)).toEqual(rowTexts(oneRow).slice(0, 30));
  });
});

describe('a line whose amount is faded', () => {
  const line = (numbers: string) =>
    parseReceipt(toRows(['EXAMPLE MART', 'Sl Description Qty MRP Dis Amt Amount', `7 30014 ${numbers}`, 'XYZ Carrot', 'Act. MRP= 220.00', 'Sub-Total: 900.00', 'Net Amount: 900.00']), { today: TODAY });

  it.each([
    ['only marks', '0.7000 220.00 0.00 SI >'],
    ['a comma and a dash', '0,7000 220.00 0.00 15-400'],
    ['a stray point and a dollar sign', '0.7.000 220.00 0 00 $4.00'],
    ['its last digits', '0.7000 220.00 0.00 154 6'],
    ['its middle', '0.7000 220.00 0.00 1 00'],
    ['all of it', '0.7000 220.00 0.00'],
  ])('is suggested and marked: %s', (_, numbers) => {
    const parsed = line(numbers);
    expect(parsed.items).toEqual([{ name: 'XYZ Carrot', quantity: 0.7, unitPriceMinor: 22_000, totalMinor: 15_400, needsReview: true, totalSuggested: true }]);
    expect(parsed.unreadRows).toEqual([]);
  });

  it.each(['154 00', '154 90', '15400'])('is suggested once when the other photo left it on a row of its own: %s', (stray) => {
    const parsed = parseReceipt(toRows(['EXAMPLE MART', 'Sl Description Qty MRP Dis Amt Amount', '7 30014 0.7000 220.00 0.00 1 5 90', stray, 'XYZ Carrot', 'Act. MRP= 220.00', 'Sub-Total: 154.00', 'Net Amount: 154.00']), { today: TODAY });
    expect(parsed.items).toMatchObject([{ name: 'XYZ Carrot', quantity: 0.7, totalMinor: 15_400, totalSuggested: true }]);
    expect(parsed.unreadRows).toEqual([]);
  });

  it('is an item although its serial number was read as a mark', () => {
    const parsed = parseReceipt(toRows(['EXAMPLE MART', 'Sl Description Qty MRP Dis Amt Amount', '_ 30014 0.7000 220.00 0.00 154.00', 'XYZ Carrot', 'Act. MRP= 220.00', 'Net Amount: 154.00']), { today: TODAY });
    expect(parsed.items).toMatchObject([{ name: 'XYZ Carrot', quantity: 0.7, totalMinor: 15_400, needsReview: false }]);
  });

  it('is read when only decimal points are missing and the product confirms it', () => {
    expect(line('1.0000 750.00 40 00 750 00').items).toEqual([{ name: 'XYZ Carrot', quantity: 1, unitPriceMinor: 75_000, totalMinor: 75_000, needsReview: false }]);
    expect(line('1.0000 750.00 40 00 710 00').items[0]).toMatchObject({ totalMinor: 71_000 });
  });

  it('keeps a readable amount that disagrees, with its quantity and price, marked', () => {
    expect(line('0.7000 220.00 0.00 154.80').items).toEqual([{ name: 'XYZ Carrot', quantity: 0.7, unitPriceMinor: 22_000, totalMinor: 15_480, needsReview: true }]);
  });
});

describe('the photo strip of a short piece', () => {
  const photo = { width: 1000, height: 2000 };

  it('shows most of the width of the photo around it', () => {
    const strip = stripAround({ left: 600, right: 660, top: 500, bottom: 530 }, photo);
    expect(strip.right - strip.left).toBeCloseTo(700);
    expect(strip).toMatchObject({ top: 464, bottom: 566 });
  });

  it('stays inside the photo and holds all of a long line', () => {
    expect(stripAround({ left: 930, right: 990, top: 5, bottom: 35 }, photo)).toMatchObject({ right: 1000, top: 0 });
    const long = stripAround({ left: 20, right: 970, top: 500, bottom: 530 }, photo);
    expect(long.left).toBeLessThanOrEqual(20);
    expect(long.right).toBeGreaterThanOrEqual(970);
  });
});
