import { parseReceipt } from '@/domain/receipt/parse-receipt';
import type { ReceiptRow } from '@/domain/receipt/types';

import { makeReceipt, rowTexts } from '../helpers/receipt-fixture';

const TODAY = '2026-12-08';
const toRows = (texts: readonly string[]): ReceiptRow[] => texts.map((text) => ({ text, cells: [text] }));
const parse = (texts: readonly string[]) => parseReceipt(toRows(texts), { today: TODAY });

describe('parseReceipt: generated supershop layouts', () => {
  it('reads every field of a 45-item receipt', () => {
    const receipt = makeReceipt({ itemCount: 45 });
    const parsed = parse(rowTexts(receipt.printed));

    expect(parsed.merchant).toBe('FRESHMART SUPER SHOP');
    expect(parsed.receiptDate).toBe('2026-12-05');
    expect(parsed.items).toHaveLength(45);
    expect(parsed.items.map((item) => item.name)).toEqual(receipt.items.map((item) => item.name));
    expect(parsed.items.map((item) => item.totalMinor)).toEqual(receipt.items.map((item) => item.totalMinor));
    expect(parsed.items.map((item) => item.unitPriceMinor)).toEqual(receipt.items.map((item) => item.unitPriceMinor));
    expect(parsed.items.map((item) => item.quantity)).toEqual(receipt.items.map((item) => item.quantityMilli / 1000));
    expect(parsed.items.some((item) => item.needsReview)).toBe(false);
    expect(parsed.subtotalMinor).toBe(receipt.subtotalMinor);
    expect(parsed.taxMinor).toBe(receipt.taxMinor);
    expect(parsed.discountMinor).toBe(receipt.discountMinor);
    expect(parsed.roundingMinor).toBe(receipt.roundingMinor);
    expect(parsed.totalMinor).toBe(receipt.totalMinor);
    expect(parsed.unreadRows).toEqual([]);
  });

  it('reads the two-line layout (name above, numbers below)', () => {
    const receipt = makeReceipt({ itemCount: 20, layout: 'two-line', tax: 'included' });
    const parsed = parse(rowTexts(receipt.printed));
    expect(parsed.items.map((item) => item.name)).toEqual(receipt.items.map((item) => item.name));
    expect(parsed.items.map((item) => item.totalMinor)).toEqual(receipt.items.map((item) => item.totalMinor));
    expect(parsed.taxMinor).toBe(receipt.taxMinor);
    expect(parsed.totalMinor).toBe(receipt.totalMinor);
  });

  it('finds the items without a table header', () => {
    const receipt = makeReceipt({ itemCount: 10, tableHeader: false, tax: 'none', discountMinor: 0 });
    const parsed = parse(rowTexts(receipt.printed));
    expect(parsed.items).toHaveLength(10);
    expect(parsed.merchant).toBe('FRESHMART SUPER SHOP');
    expect(parsed.taxMinor).toBeNull();
    expect(parsed.discountMinor).toBeNull();
    expect(parsed.totalMinor).toBe(receipt.totalMinor);
  });
});

describe('parseReceipt: item rows', () => {
  const head = ['CITY MART', 'Item Qty Rate Amount'];

  it.each([
    ['Miniket Rice 5kg 1 420.00 420.00', 'Miniket Rice 5kg', 1, 42000, 42000],
    ['Fresh Milk 1L 2 x 95.00 190.00', 'Fresh Milk 1L', 2, 9500, 19000],
    ['Fresh Milk 1L 2x95.00 190.00', 'Fresh Milk 1L', 2, 9500, 19000],
    ['Onion Local 1.250 60.00 75.00', 'Onion Local', 1.25, 6000, 7500],
    ['Onion Local 1.250 KG x 60.00 75.00', 'Onion Local', 1.25, 6000, 7500],
    ['Rice 5 KG 1 420.00 420.00', 'Rice 5 KG', 1, 42000, 42000],
    ['Green Tea 50 Bags 2 180.00 360.00', 'Green Tea 50 Bags', 2, 18000, 36000],
    ['Coca Cola 250 1 35.00 35.00', 'Coca Cola 250', 1, 3500, 3500],
    ['Basmati Rice 1,250.00 2 2,500.00', 'Basmati Rice', 2, 125000, 250000],
    ['Bath Soap 100g 3 ৳40.00 ৳120.00', 'Bath Soap 100g', 3, 4000, 12000],
  ])('reads %p', (row, name, quantity, unitPriceMinor, totalMinor) => {
    const parsed = parse([...head, row, 'Total 1.00']);
    expect(parsed.items).toEqual([{ name, quantity, unitPriceMinor, totalMinor, needsReview: false }]);
  });

  it('reads an amount-only row and a quantity-and-amount row', () => {
    const parsed = parse([...head, 'Bread Large 60.00', 'Eggs Loose 6 72.00', 'Total 132.00']);
    expect(parsed.items).toEqual([
      { name: 'Bread Large', quantity: null, unitPriceMinor: null, totalMinor: 6000, needsReview: false },
      { name: 'Eggs Loose', quantity: 6, unitPriceMinor: null, totalMinor: 7200, needsReview: false },
    ]);
  });

  it('marks a line whose columns do not multiply out, and keeps the printed total', () => {
    const parsed = parse([...head, 'Butter 200g 2 240.00 430.00', 'Total 430.00']);
    expect(parsed.items[0]).toEqual({ name: 'Butter 200g', quantity: 2, unitPriceMinor: 24000, totalMinor: 43000, needsReview: true });
  });

  it('drops the serial number when the table has a serial column', () => {
    const parsed = parse(['CITY MART', 'SL Item Qty Rate Amount', '1 7 Up 250ml 2 35.00 70.00', '2. Bread 1 60.00 60.00', 'Total 130.00']);
    expect(parsed.items.map((item) => item.name)).toEqual(['7 Up 250ml', 'Bread']);
  });

  it('keeps a leading number when there is no serial column', () => {
    const parsed = parse([...head, '7 Up 250ml 2 35.00 70.00', 'Total 70.00']);
    expect(parsed.items[0]?.name).toBe('7 Up 250ml');
  });

  it.each([
    'Ball Point Pen 2 10.00 20.00',
    'Total Care Toothpaste 1 120.00 120.00',
    'Cashew Nut 200g 1 450.00 450.00',
    'SD Card 16GB 1 450.00 450.00',
    'Round Bread 1 60.00 60.00',
    'Boneless Chicken 1.250 520.00 650.00',
    'Tax Free Notebook 2 50.00 100.00',
    'Discount Tissue Box 3 40.00 120.00',
  ])('keeps %p as an item despite its wording', (row) => {
    const parsed = parse([...head, row, 'Soap 1 40.00 40.00', 'Sub Total 999.00', 'Net Payable 999.00']);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.subtotalMinor).toBe(99900);
  });

  it('reads a negative discount line among the items as a negative line for review', () => {
    const parsed = parse([...head, 'Shampoo 340ml 1 350.00 350.00', 'Item Discount -35.00', 'Soap 1 40.00 40.00', 'Sub Total 355.00']);
    expect(parsed.items.map((item) => item.totalMinor)).toEqual([35000, -3500, 4000]);
    expect(parsed.items[1]).toMatchObject({ name: 'Item Discount', needsReview: true });
    expect(parsed.subtotalMinor).toBe(35500);
  });

  it('skips barcodes and separators, and reports rows with an amount it could not read', () => {
    const parsed = parse([...head, '8941100500123', '----------', 'Milk 1L 1 95.00 95.00', '95.00', 'GROCERY', 'Total 95.00']);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.unreadRows).toEqual(['95.00']);
  });
});

describe('parseReceipt: totals block', () => {
  const head = ['CITY MART', 'Item Qty Rate Amount', 'Milk 1L 2 95.00 190.00', 'Bread 1 60.00 60.00'];

  it('reads the standard block and ignores payment and count lines', () => {
    const parsed = parse([
      ...head,
      'Sub Total 250.00',
      'VAT (5%) 12.50',
      'Discount 10.00',
      'Rounding (-) 0.50',
      'Net Payable 252.00',
      'Cash 500.00',
      'Change 248.00',
      'Total Items: 2 Total Qty: 3',
      'Total Savings 10.00',
    ]);
    expect(parsed).toMatchObject({ subtotalMinor: 25000, taxMinor: 1250, discountMinor: 1000, roundingMinor: -50, totalMinor: 25200 });
  });

  it.each([
    ['Grand Total 250.00', 25000],
    ['GRAND TOTAL: 250.00', 25000],
    ['Net Amount 250.00', 25000],
    ['Total Payable Tk 250.00', 25000],
    ['Amount Due 250.00', 25000],
    ['Total (Incl. VAT) 250.00', 25000],
    ['Net Payable (Cash) 250.00', 25000],
    ['TOTAL 250.00', 25000],
    ['Total: ৳250.00', 25000],
    ['Total 250', 25000],
    ['Total BDT 1,250.00/-', 125000],
  ])('reads %p as the total', (row, expected) => {
    expect(parse([...head, row]).totalMinor).toBe(expected);
  });

  it('treats a plain Total above Net Payable as the subtotal', () => {
    const parsed = parse([...head, 'Total 250.00', 'VAT 12.50', 'Net Payable 262.50']);
    expect(parsed).toMatchObject({ subtotalMinor: 25000, taxMinor: 1250, totalMinor: 26250 });
  });

  it('treats the first of two different plain totals as the subtotal', () => {
    const parsed = parse([...head, 'Total 250.00', 'Discount 10.00', 'Total 240.00']);
    expect(parsed).toMatchObject({ subtotalMinor: 25000, discountMinor: 1000, totalMinor: 24000 });
  });

  it('adds up adjacent tax lines but not a later tax summary', () => {
    const parsed = parse([...head, 'Sub Total 250.00', 'VAT 12.50', 'SD 5.00', 'Net Payable 267.50', 'Cash 300.00', 'VAT 5% 250.00 12.50']);
    expect(parsed.taxMinor).toBe(1750);
  });

  it('takes a "Total VAT" or "Total Discount" line as the sum, not as one more line', () => {
    const parsed = parse([
      ...head,
      'Sub Total 250.00',
      'Member Discount -6.00',
      'Coupon Discount (4.00)',
      'Total Discount 10.00',
      'VAT 5% 7.50',
      'VAT 15% 5.00',
      'Total VAT 12.50',
      'Net Payable 252.50',
    ]);
    expect(parsed.discountMinor).toBe(1000);
    expect(parsed.taxMinor).toBe(1250);
  });

  it('reads discounts printed negative, in brackets or with a trailing minus', () => {
    expect(parse([...head, 'Sub Total 250.00', 'Discount -10.00', 'Net Payable 240.00']).discountMinor).toBe(1000);
    expect(parse([...head, 'Sub Total 250.00', 'Discount (10.00)', 'Net Payable 240.00']).discountMinor).toBe(1000);
    expect(parse([...head, 'Sub Total 250.00', 'Discount 10.00-', 'Net Payable 240.00']).discountMinor).toBe(1000);
  });

  it('takes the amount from the next row when the label stands alone', () => {
    const parsed = parse([...head, 'Sub Total 250.00', 'Grand Total', '250.00', 'Cash 500.00']);
    expect(parsed.totalMinor).toBe(25000);
  });

  it('leaves totals empty when the bottom of the receipt was not captured', () => {
    const parsed = parse(head);
    expect(parsed.items).toHaveLength(2);
    expect(parsed).toMatchObject({ subtotalMinor: null, taxMinor: null, discountMinor: null, roundingMinor: null, totalMinor: null });
  });

  it('does not read payment lines as items when no total line was read', () => {
    const parsed = parse([...head, 'Cash 500.00', 'Change 250.00']);
    expect(parsed.items).toHaveLength(2);
  });
});

describe('parseReceipt: header', () => {
  it('skips address and contact rows when choosing the merchant', () => {
    const parsed = parse(['*** MEENA SUPER STORE ***', 'House 12, Road 5, Dhanmondi', 'Tel: 01700-000000', 'Item Qty Rate Amount', 'Milk 1 95.00 95.00']);
    expect(parsed.merchant).toBe('MEENA SUPER STORE');
  });

  it('does not read header numbers as items', () => {
    const parsed = parse(['CITY MART', 'House 12 Road 5 Gulshan 1', 'Hotline 16469', 'Milk 1L 1 95.00 95.00', 'Total 95.00']);
    expect(parsed.items.map((item) => item.name)).toEqual(['Milk 1L']);
  });

  it('prefers the date on a row labelled as the date', () => {
    const parsed = parse(['CITY MART', 'Licence valid till 01/01/2026', 'Date: 05/12/2026', 'Item Qty Rate Amount', 'Milk 1 95.00 95.00']);
    expect(parsed.receiptDate).toBe('2026-12-05');
  });

  it('returns empty results for empty or unreadable input', () => {
    const empty = parse([]);
    expect(empty).toMatchObject({ merchant: null, receiptDate: null, items: [], totalMinor: null });
    const noise = parse(['@@##', '....', '12']);
    expect(noise.items).toEqual([]);
    expect(noise.totalMinor).toBeNull();
  });
});
