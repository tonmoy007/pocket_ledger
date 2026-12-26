import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseReceipt } from '@/domain/receipt/parse-receipt';

/**
 * Rows as Apple Vision returns them for printed receipts, with every shop, person, product, number
 * and price made up. Each block keeps the row order and the misreadings of a layout that failed.
 */
const blocks = new Map(
  readFileSync(join(__dirname, '../fixtures/receipts/iphone-layouts.txt'), 'utf8')
    .split(/^== /m)
    .slice(1)
    .map((block) => {
      const [title = '', ...lines] = block.trimEnd().split('\n');
      return [title, lines] as const;
    }),
);

function read(title: string) {
  const lines = blocks.get(title);
  if (!lines) throw new Error(`No block ${title}`);
  return parseReceipt(
    lines.map((line) => ({ cells: line.split(' | '), text: line.split(' | ').join(' ') })),
    { today: '2026-12-27' },
  );
}

const items = (title: string) => read(title).items.map((item) => [item.name, item.quantity, item.unitPriceMinor, item.totalMinor, item.needsReview]);
const sums = (title: string) => {
  const { merchant, subtotalMinor, discountMinor, totalMinor, unreadRows } = read(title);
  return [merchant, subtotalMinor, discountMinor, totalMinor, unreadRows.length];
};

describe('receipt layouts read on an iPhone', () => {
  it('takes the shop from the memo title and drops codes from names', () => {
    expect(sums('numbers above names')).toEqual(['Tulip Bazar', 42500, 0, 42500, 0]);
    expect(items('numbers above names')).toEqual([
      ['Karim Coconut Butter Soft&Pure 1', 1, 4000, 4000, false],
      ['Lumia Wonderfully Mild Fresh Lotn', 1, 38500, 38500, false],
    ]);
  });

  it('keeps lines whose quantity was not read', () => {
    expect(sums('quantity not read')).toEqual(['Tulip Bazar', 35200, 0, 35200, 0]);
    expect(items('quantity not read').map((item) => [item[0], item[3]])).toEqual([
      ['Sundari Coriander Powder 200gm', 14000],
      ['Bun Sesame Big (Bakery) 1pc', 13200],
      ['Sundari Plain Soup Flavouring Mix B', 8000],
    ]);
  });

  it('accepts weights printed to two decimals and a damaged retail price row', () => {
    expect(sums('weights to two decimals')).toEqual([null, 233535, 0, 233500, 0]);
    expect(items('weights to two decimals').slice(2, 4)).toEqual([
      ['Pabda (Big) kg TSM', 0.51, 65000, 32825, false],
      ['Bagda Prawn Big TSM Kg', 1.35, 118000, 158710, false],
    ]);
  });

  it('reads a comma as the decimal point and joins a logo on two rows', () => {
    expect(sums('comma for the decimal point')).toEqual(['TOP SUNDAY MART', 45742, 0, 45700, 0]);
    expect(items('comma for the decimal point')[2]).toEqual(['TSM Sweet Corn Loose', 0.405, 32000, 12960, false]);
  });

  it('marks a line whose numbers do not multiply', () => {
    expect(items('header misread')).toEqual([['Rahim Green Leaf Tea Poly 500gm', 1, 42020, 42000, true]]);
  });

  it('finds amounts printed or read a row above their label', () => {
    expect(sums('subtotal above its label').slice(1)).toEqual([142743, 0, 142700, 0]);
    expect(sums('every amount one row high')).toEqual([null, 1357436, 7400, 1350000, 0]);
  });

  it('puts names on two rows back together, but not descriptions', () => {
    expect(items('names over two rows').map((item) => item[0])).toEqual(['First Month', 'REGISTRATION FOR WEEKEND ART']);
    expect(sums('names over two rows')).toEqual(['SHANTINAGAR ART ACADEMY & TRAINING INSTITUTE', 165000, 0, 165000, 0]);
    expect(items('sizes and descriptions under the name').map((item) => item[0])).toEqual([
      'Ink Stick > Zorin 5ml',
      'Ink Stick > Clearflow Softline PF',
      'Paint > Lila 100ml',
    ]);
  });

  it('knows a damaged subtotal label by its amount', () => {
    expect(sums('damaged labels')).toEqual([null, 196075, 4000, 192100, 0]);
    expect(items('damaged labels')).toHaveLength(3);
  });

  it('reads card machine slips, and marks an amount that was hard to read', () => {
    expect(read('card slip')).toMatchObject({ kind: 'card_slip', merchant: 'TULIP SWEETS', receiptDate: '2026-12-25', totalMinor: 34000, totalNeedsReview: false, items: [] });
    for (const title of ['damaged slip, label not read', 'damaged slip, amount above its label']) {
      expect(read(title)).toMatchObject({ kind: 'card_slip', merchant: 'PEN HOUSE', receiptDate: '2026-12-25', totalMinor: 218500, totalNeedsReview: true });
    }
  });
});
