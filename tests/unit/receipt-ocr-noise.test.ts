import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseReceipt } from '@/domain/receipt/parse-receipt';
import { reconcileReceipt } from '@/domain/receipt/reconcile';
import type { ReceiptRow } from '@/domain/receipt/types';

const TODAY = '2026-12-08';
const toRows = (texts: readonly string[]): ReceiptRow[] => texts.map((text) => ({ text, cells: [text] }));
const parse = (texts: readonly string[]) => parseReceipt(toRows(texts), { today: TODAY });
const head = ['CITY MART', 'Item Qty Rate Amount'];

describe('numbers broken up by OCR', () => {
  it.each([
    ['Hair Shampoo 400ml 3 750.00 2,250. 00', 225000],
    ['Hair Shampoo 400ml 3 750.00 2,250 .00', 225000],
    ['Hair Shampoo 400ml 3 750.00 2, 250.00', 225000],
    ['Dish Soap 750ml 1 750.0O 750.00', 75000],
    ['Rui Fish Cut 0.750 170.00 127.5O', 12750],
    ['Bread Loaf l 60.OO 60.00', 6000],
  ])('reads %p', (row, totalMinor) => {
    const parsed = parse([...head, row, 'Total 1.00']);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]?.totalMinor).toBe(totalMinor);
    expect(parsed.unreadRows).toEqual([]);
  });

  it('keeps the name intact when it repairs the numbers', () => {
    const parsed = parse([...head, 'Hair Shampoo 40Oml 3 750.0O 2,250. 00', 'Total 1.00']);
    expect(parsed.items[0]).toEqual({ name: 'Hair Shampoo 40Oml', quantity: 3, unitPriceMinor: 75000, totalMinor: 225000, needsReview: false });
  });

  it('does not turn letters into digits outside a decimal number', () => {
    const parsed = parse([...head, 'Olive Oil lL 1 950.00 950.00', 'Total 1.00']);
    expect(parsed.items[0]?.name).toBe('Olive Oil lL');
  });

  it('marks a line that is off by a few poisha, and keeps the amount as read', () => {
    const parsed = parse([...head, 'Facial Tissue 2 Box 1 720.00 720.09', 'Total 1.00']);
    expect(parsed.items[0]).toEqual({ name: 'Facial Tissue 2 Box', quantity: 1, unitPriceMinor: 72000, totalMinor: 72009, needsReview: true });
  });

  it('allows one poisha of rounding on a weighed quantity, but nothing on a whole one', () => {
    const weighed = parse([...head, 'Green Chili Loose 1.250 122.50 153.12', 'Chicken 2.250 457.50 1,029.38', 'Total 1.00']);
    expect(weighed.items.map((item) => item.needsReview)).toEqual([false, false]);
    const whole = parse([...head, 'Soap 2 40.00 80.01', 'Total 1.00']);
    expect(whole.items[0]?.needsReview).toBe(true);
  });

  it('reports a row whose last number cannot be read, instead of dropping it', () => {
    const parsed = parse([...head, 'Rui Fish Cut 0.750 170.00 12?.50', 'Soap 1 40.00 40.00', 'Total 1.00']);
    expect(parsed.items.map((item) => item.name)).toEqual(['Soap']);
    expect(parsed.unreadRows).toEqual(['Rui Fish Cut 0.750 170.00 12?.50']);
  });
});

/**
 * Text that ML Kit (Latin, bundled model) returned on an Android emulator for three
 * overlapping photos of a generated 42-item receipt, after row grouping and stitching.
 * The receipt is synthetic; the recognition errors in it are real.
 */
describe('ML Kit output for a generated 42-item receipt in three photos', () => {
  const rows = readFileSync(join(__dirname, '../fixtures/ocr/mlkit-green-basket-3-photos.txt'), 'utf8')
    .split('\n')
    .filter((line) => line.length > 0);
  const parsed = parse(rows);

  it('reads the header and every item line', () => {
    expect(parsed.merchant).toBe('GREEN BASKET SUPER SHOP');
    expect(parsed.receiptDate).toBe('2026-12-06');
    expect(parsed.items).toHaveLength(42);
    expect(parsed.unreadRows).toEqual([]);
    expect(parsed.items[0]).toEqual({ name: 'Chinigura Rice 2kg', quantity: 1, unitPriceMinor: 21250, totalMinor: 21250, needsReview: false });
    expect(parsed.items[41]).toEqual({ name: 'Banana Dozen', quantity: 1, unitPriceMinor: 64500, totalMinor: 64500, needsReview: false });
  });

  it('reads the amounts the engine broke up', () => {
    const byName = new Map(parsed.items.map((item) => [item.name, item]));
    expect(byName.get('Hair Shampoo 40Oml')?.totalMinor).toBe(225000);
    expect(byName.get('Glass Cleaner 500ml')?.totalMinor).toBe(169500);
    expect(byName.get('Cashew Nuts 250g')?.totalMinor).toBe(180000);
    expect(byName.get('Rui Fish Cut')).toMatchObject({ quantity: 0.75, unitPriceMinor: 17000, totalMinor: 12750 });
    expect(byName.get('Dish Soap 750ml')).toMatchObject({ quantity: 1, unitPriceMinor: 75000, totalMinor: 75000 });
    // The quantity "1" was not recognized on this row; rate equal to amount implies it.
    expect(byName.get('Ball Point Pen 10pcs')).toMatchObject({ quantity: 1, unitPriceMinor: 61500, totalMinor: 61500 });
  });

  it('flags only the line with a misread digit (720.00 read as 720.09)', () => {
    expect(parsed.items.filter((item) => item.needsReview).map((item) => item.name)).toEqual(['Facial Tissue 2 Box']);
  });

  it('reads the totals block and reconciles it', () => {
    expect(parsed).toMatchObject({ subtotalMinor: 2934688, discountMinor: 12500, taxMinor: 139747, roundingMinor: 12, totalMinor: 2922200 });
    const result = reconcileReceipt({
      itemTotalsMinor: parsed.items.map((item) => item.totalMinor),
      subtotalMinor: parsed.subtotalMinor,
      taxMinor: parsed.taxMinor,
      discountMinor: parsed.discountMinor,
      roundingMinor: parsed.roundingMinor,
      totalMinor: parsed.totalMinor,
    });
    // The misread 720.09 leaves the items 9 poisha over the subtotal: inside the ৳1 tolerance.
    expect(result.items).toEqual({ status: 'matched', differenceMinor: 9 });
    expect(result.total).toMatchObject({ status: 'matched', rule: 'tax_included', differenceMinor: 0 });
  });
});
