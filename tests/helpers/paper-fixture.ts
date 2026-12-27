import type { OcrLine, OcrPage } from '@/domain/receipt/types';

import { makeItems, money, type PrintedRow } from './receipt-fixture';

/**
 * Made-up photos of paper that is not flat, read the way Apple Vision reads it: the tilt changes
 * along the receipt, angles are rough, and characters are misread. Not scans of real receipts.
 */

/** Repeatable random numbers from 0 to 1. */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/** A long receipt with quantity, price, discount and amount on each line, header and totals included. */
export function longReceipt(itemCount: number): PrintedRow[] {
  const cell = (text: string, column: number) => ({ text, column });
  const items = makeItems(itemCount);
  const total = items.reduce((sum, item) => sum + item.totalMinor, 0);
  return [
    [cell('GREEN BASKET', 16)],
    [cell('House 12, Road 5, Dhanmondi, Dhaka', 5)],
    [cell('Date: 05/12/2026 14:35', 0)],
    [cell('Item', 0), cell('Qty', 25), cell('Price', 32), cell('Disc', 40), cell('Amount', 46)],
    ...items.map((item): PrintedRow => {
      const amount = money(item.totalMinor);
      return [cell(item.name, 0), cell((item.quantityMilli / 1000).toFixed(4), 24), cell(money(item.unitPriceMinor), 32), cell('0.00', 40), cell(amount, 52 - amount.length)];
    }),
    [cell('Sub Total:', 24), cell(money(total), 43)],
    [cell('Net Payable:', 24), cell(money(total), 43)],
    [cell('Thank you for shopping with us', 8)],
  ];
}

/** The same with three rows per item, as some shops print it: numbers after a code, the name, the retail price. */
export function codedReceipt(itemCount: number): PrintedRow[] {
  const cell = (text: string, column: number) => ({ text, column });
  const items = makeItems(itemCount);
  const total = items.reduce((sum, item) => sum + item.totalMinor, 0);
  return [
    [cell('GREEN BASKET', 16)],
    [cell('House 12, Road 5, Dhanmondi, Dhaka', 5)],
    [cell('Date: 05/12/2026 14:35', 0)],
    [cell('Sl Description', 0), cell('Qty', 25), cell('MRP', 32), cell('Dis Amt', 38), cell('Amount', 46)],
    ...items.flatMap((item, index): PrintedRow[] => {
      const amount = money(item.totalMinor);
      return [
        [cell(`${index + 1} ${30000 + index * 7}`, 0), cell((item.quantityMilli / 1000).toFixed(4), 22), cell(money(item.unitPriceMinor), 31), cell('0.00', 39), cell(amount, 52 - amount.length)],
        [cell(item.name, 3)],
        [cell(`Act. MRP= ${money(item.unitPriceMinor)}`, 0)],
      ];
    }),
    [cell('Sub-Total:', 24), cell(money(total), 43)],
    [cell('Net Amount:', 24), cell(money(total), 43)],
    [cell('Thank you for shopping with us', 8)],
  ];
}

export interface PaperPhoto {
  readonly from: number;
  readonly to: number;
  /** Tilt in degrees at a place on the photo, 0 at the top and 1 at the bottom. */
  readonly tilt: (place: number) => number;
  /** Share of characters that are read as another one. */
  readonly misread?: number;
  readonly random: () => number;
}

const CHAR = 15;
const PITCH = 40;
const HEIGHT = 26;
const MARGIN = 40;
const COLUMNS = 52;
const SWAPS: Readonly<Record<string, string>> = { '0': '8', '1': '7', '5': '6', '3': '8', a: 'o', e: 'c', i: 'l', o: '0', r: 'n', t: 'l', s: '5', l: '1', B: '8', S: '5' };

export function photographPaper(printed: readonly PrintedRow[], photo: PaperPhoto): OcrPage {
  const { random } = photo;
  const count = photo.to - photo.from;
  const width = MARGIN * 2 + COLUMNS * CHAR;
  const lines: OcrLine[] = [];
  printed.slice(photo.from, photo.to).forEach((row, index) => {
    const tilt = photo.tilt(count > 1 ? index / (count - 1) : 0);
    const angle = (tilt * Math.PI) / 180;
    for (const cell of row) {
      const long = cell.text.length * CHAR;
      const x = MARGIN + cell.column * CHAR + long / 2;
      const y = MARGIN + 40 + index * PITCH + (x - width / 2) * Math.tan(angle) + (random() - 0.5) * 3;
      const boxWidth = long * Math.cos(angle) + HEIGHT * Math.abs(Math.sin(angle));
      const boxHeight = long * Math.abs(Math.sin(angle)) + HEIGHT * Math.cos(angle);
      const text = [...cell.text].map((letter) => (random() < (photo.misread ?? 0) ? (SWAPS[letter] ?? letter) : letter)).join('');
      lines.push({
        text,
        left: x - boxWidth / 2,
        top: y - boxHeight / 2,
        width: boxWidth,
        height: boxHeight,
        // Vision reports 0° for short texts and is up to a degree off on longer ones.
        angleDeg: long > 180 ? tilt + (random() - 0.5) * 2 : 0,
      });
    }
  });
  return { width, height: MARGIN * 2 + 80 + count * PITCH, lines };
}
