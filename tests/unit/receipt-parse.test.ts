import { parseReceipt, repairLabel } from '@/domain/receipt/parse-receipt';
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

describe('parseReceipt: numbers first, name below (supershop POS with a code column)', () => {
  // Synthetic copy of a real layout: serial, product code, Qty (four decimals), MRP, Dis Amt,
  // Amount on one row; the name on the next; then "Act. MRP= …" for reference.
  const rows = [
    'SAMPLE FAMILY MART',
    'UNIT-2',
    'INVOICE DATE : 05-Dec-2026 12:52:10',
    'Sl Description Qty MRP Dis Amt Amount',
    '1 A100000001 1.0000 25.00 0.00 25.00',
    'Spicy Corn Chips 31gm',
    'Act. MRP= 25.00',
    '2 2000002 2.0000 115.00 10.00 220.00',
    'Cheese Crackers 400gm',
    'Act. MRP= 115.00',
    '3 123456 1.0000 220.00 0.00 220.00',
    'Sesame Biscuits 400gm',
    'Act. MRP= 220.00',
    'Sub-Total: 465.00',
    'Discount: 0.00',
    'VAT: 0.00',
    'Net Amount: 465.00',
    'Paid Amount 0.00',
    'Previous Point: 1,604.98',
    'Earned Point: 4.65',
  ];

  it('reads each item from its numbers row and the name below it', () => {
    const parsed = parse(rows);
    expect(parsed.items.map((item) => [item.name, item.quantity, item.unitPriceMinor, item.totalMinor, item.needsReview])).toEqual([
      ['Spicy Corn Chips 31gm', 1, 2500, 2500, false],
      ['Cheese Crackers 400gm', 2, 11500, 22000, false],
      ['Sesame Biscuits 400gm', 1, 22000, 22000, false],
    ]);
    expect(parsed.itemRows).toEqual([
      [4, 5],
      [7, 8],
      [10, 11],
    ]);
    expect(parsed.unreadRows).toEqual([]);
    expect(parsed.totalMinor).toBe(46500);
    expect(parsed.subtotalMinor).toBe(46500);
    expect(parsed.receiptDate).toBe('2026-12-05');
    expect(parsed.merchant).toBe('SAMPLE FAMILY MART');
  });

  it('never reads an "Act. MRP=" line as a purchase', () => {
    const parsed = parse(['Sl Description Qty MRP Amount', 'Tea Leaves 1 50.00 50.00', 'Act. MRP= 55.00', 'MRP: 55.00', 'Total 50.00']);
    expect(parsed.items.map((item) => item.name)).toEqual(['Tea Leaves']);
    expect(parsed.unreadRows).toEqual([]);
  });

  it('reads quantities with four decimals', () => {
    const parsed = parse(['Sl Description Qty MRP Amount', 'Rice 2.5000 80.00 200.00', 'Flour 1.2345 80.00 98.76', 'Total 298.76']);
    expect(parsed.items[0]).toMatchObject({ name: 'Rice', quantity: 2.5, unitPriceMinor: 8000, totalMinor: 20000 });
    expect(parsed.items[1]).toMatchObject({ name: 'Flour', quantity: 1.2345, unitPriceMinor: 8000, totalMinor: 9876, needsReview: false });
  });

  it('keeps the name-first layout and a coded row with a name on the same line working', () => {
    const parsed = parse(['Sl Description Qty MRP Dis Amt Amount', '1 A100000001 Green Tea 1.0000 60.00 0.00 60.00', 'Total 60.00']);
    expect(parsed.items.map((item) => [item.name, item.totalMinor])).toEqual([['Green Tea', 6000]]);
  });
});

describe('parseReceipt: layouts from real Dhaka supershop receipts (synthetic copies)', () => {
  it('reads a weighed item with a four-decimal quantity and a rounded net amount', () => {
    const parsed = parse([
      'SAMPLE FAMILY MART',
      'INVOICE DATE : 23-Oct-2026 12:39:49',
      'Customer Name:',
      'Mobile No.:',
      'Sl Description Qty MRP Dis Amt Amount',
      '1 30001 0.6300 90.00 0.00 56.70',
      'Fresh Cucumber Local',
      'Act. MRP= 90.00',
      'Sub-Total: 56.70',
      'Discount: 0.00',
      'VAT: 0.00',
      'Net Amount: 57.00',
      'Paid Amount 100.00',
      'Change Amount: 43.00',
      'In Word: Taka. fifty-seven only.',
      'CASH',
      '57.00',
      'Previous Point: 0.00',
    ]);
    expect(parsed.items.map((item) => [item.name, item.quantity, item.unitPriceMinor, item.totalMinor])).toEqual([
      ['Fresh Cucumber Local', 0.63, 9000, 5670],
    ]);
    expect(parsed.subtotalMinor).toBe(5670);
    expect(parsed.totalMinor).toBe(5700);
    expect(parsed.receiptDate).toBe('2026-10-23');
    expect(parsed.unreadRows).toEqual([]);
  });

  it('reads a cash memo with a two-row header, article codes, a unit column and "Tk." after amounts', () => {
    const parsed = parse([
      'Mushak-6.3',
      'SAMPLE BAZAR',
      'Sample Tower, Plot: 1/A, Sample Street',
      '---- Sample Bazar Cash Memo ----',
      'Invoice#: INV\\000002\\POS000002 Cashier: 100001',
      'Bill Date: 05-12-2026 Time: 12:19',
      'Sl. Article Description UM',
      'Quantity Unit Price Discount Total(TK)',
      '1 ABCDEFGH0126 Sample Petroleum Jelly Pure&Care 1 EA',
      '1.00 30.00 0.00 30.00',
      '2 ABCDEFGH0070 Sample Soft Moist Crea EA',
      '2.00 220.00 11.00 429.00',
      'Item Total : 459.00 Tk.',
      'Bill Summary',
      'Sub Total (Qty x Price) : 470.00 Tk.',
      'Total Discount Amount : 11.00 Tk.',
      'Net Payable Amount : 459.00 Tk.',
      'Payment Details',
      'CBL Amount : 459.00 Tk.',
      'Applicable VAT is included in the price',
    ]);
    expect(parsed.items.map((item) => [item.name, item.quantity, item.unitPriceMinor, item.totalMinor, item.needsReview])).toEqual([
      ['Sample Petroleum Jelly Pure&Care 1', 1, 3000, 3000, false],
      ['Sample Soft Moist Crea', 2, 22000, 42900, false],
    ]);
    expect(parsed.unreadRows).toEqual([]);
    expect(parsed.totalMinor).toBe(45900);
    expect(parsed.discountMinor).toBe(1100);
    expect(parsed.receiptDate).toBe('2026-12-05');
  });

  describe('discounts on the lines (D-300)', () => {
    const memo = (header: string, totals: readonly string[], amount = '790.00') =>
      parse(['SAMPLE BAZAR', 'Bill Date: 05-12-2026', header, 'Sample Milk Powder 1.0000 790.00 50.00 ' + amount, 'Sample Salt 2.0000 40.00 0.00 80.00', ...totals]).items.map((item) => item.discountMinor);

    it('keeps one that the amount is still without, when the receipt takes it off below', () => {
      const totals = ['Sub Total 870.00', 'Discount 50.00', 'Net Payable 820.00'];
      expect(memo('Item Qty Price Disc Amount', totals)).toEqual([5000, undefined]);
      expect(memo('Item Qty Price Amount', totals)).toEqual([5000, undefined]);
      // More was taken off than the lines say: a member's discount, for example.
      expect(memo('Item Qty Price Disc Amount', ['Sub Total 870.00', 'Discount 70.00', 'Net Payable 800.00'])).toEqual([5000, undefined]);
    });

    it('leaves out one that the amount already has, and a third column that is not a discount', () => {
      expect(memo('Item Qty Price Disc Amount', ['Sub Total 820.00', 'Net Payable 820.00'], '740.00')).toEqual([undefined, undefined]);
      expect(memo('Item Qty Price VAT Amount', ['Sub Total 870.00', 'VAT 50.00', 'Net Payable 920.00'])).toEqual([undefined, undefined]);
      expect(memo('Item Qty Price VAT Amount', ['Sub Total 870.00', 'Discount 70.00', 'Net Payable 800.00'])).toEqual([undefined, undefined]);
    });
  });

  // Synthetic copies of what the owner's receipts of December 2026 showed (docs/milestones/m3.md).
  const family = (labelledSubtotal: string) => [
    'SAMPLE FAMILY MART',
    'INVOICE DATE : 03-Dec-2026 12:39:49',
    'Sl Description Qty MRP Dis Amt Amount',
    '1 30001 0.3813 118.00 0.00 44.99',
    'Fresh Chilli Local',
    'Act. MRP= 118.00',
    '2 8900000000001 1.0000 130.00 12.00 130.00',
    'Sample Flour 2 Kg',
    'Act. MRP= 130.00',
    '3 8900000000002 2.0000 230.00 40.00 460.00',
    'Sample Eggs 12pcs Box',
    'Act. MRP= 230.00',
    labelledSubtotal,
    'Discount: 52.00',
    'VAT: 0.00',
    'Net Amount: 582.00',
    'Paid Amount 0.00',
  ];
  const familyItems = [
    ['Fresh Chilli Local', 0.3813, 11800, 4499, false],
    ['Sample Flour 2 Kg', 1, 13000, 13000, false],
    ['Sample Eggs 12pcs Box', 2, 23000, 46000, false],
  ];

  it.each(['Sub-Total: 634.99', 'Sub T tal: 634.99', 'Suh T tal: 634.99'])(
    'reads four-decimal weights, amounts printed before the discount and the subtotal row %p',
    (subtotal) => {
      const parsed = parse(family(subtotal));
      expect(parsed.items.map((item) => [item.name, item.quantity, item.unitPriceMinor, item.totalMinor, item.needsReview])).toEqual(familyItems);
      expect(parsed.unreadRows).toEqual([]);
      expect(parsed.subtotalMinor).toBe(63499);
      expect(parsed.discountMinor).toBe(5200);
      expect(parsed.totalMinor).toBe(58200);
    },
  );

  it('keeps the last row as a purchase unless both its label and the total say it is the subtotal', () => {
    // The total does not follow from the row's amount.
    expect(parse(family('Sub T tal: 700.00')).items).toHaveLength(4);
    // The total follows from it, but the name is nothing like "subtotal".
    expect(parse(family('Sample Rice 634.99')).items).toHaveLength(4);
  });

  it('separates a unit that ran into the end of a long name', () => {
    const parsed = parse([
      'Sl. Article Description UM',
      'Quantity Unit Price Discount Total(TK)',
      '1 ABCDEFXX007 Sample Surface Cleaner Citrus 9EA',
      '1.00 315.00 0.00 315.00',
      'Net Payable Amount : 315.00 Tk.',
    ]);
    expect(parsed.items.map((item) => item.name)).toEqual(['Sample Surface Cleaner Citrus 9']);
  });

  it('keeps a number at the start of a name printed below its numbers row', () => {
    const parsed = parse(['Sl Description Qty MRP Dis Amt Amount', '1 50000001 1.0000 40.00 0.00 40.00', '7 Up 250ml', 'Net Amount: 40.00']);
    expect(parsed.items.map((item) => item.name)).toEqual(['7 Up 250ml']);
  });
});

describe('parseReceipt: text-reader slips seen on a real phone scan', () => {
  // Synthetic rows in the shape the phone's text reader produced for a real receipt.
  const rows = [
    'SAMPLE FAMILY MART',
    'INVOICE DATE : 23-Oct-2026 12:39:49',
    'Sl Description Qty MRP Dis Amt Amount',
    '1 30001 0.6300 90.00 0 00 56.70',
    'Fresh Cucumber Local',
    'Act. MRP= 90.00',
    'Sub To tal 56.70',
    'Discount 0.00',
    'VAT 0.00',
    'Net Ansount 57.00',
    'Paid Amount 100.00',
    'Change Arnount 43.00',
  ];

  it('reads the item and the totals despite split and misread label words', () => {
    const parsed = parse(rows);
    expect(parsed.items.map((item) => [item.name, item.quantity, item.totalMinor])).toEqual([['Fresh Cucumber Local', 0.63, 5670]]);
    expect(parsed.unreadRows).toEqual([]);
    expect(parsed.subtotalMinor).toBe(5670);
    expect(parsed.totalMinor).toBe(5700);
  });

  it('repairs label words only, never names', () => {
    expect(repairLabel('Sub To tal 56.70')).toBe('subtotal 56.70');
    expect(repairLabel('Net Ansount 57.00')).toBe('Net amount 57.00');
    expect(repairLabel('Grand To tal')).toBe('Grand total');
    expect(repairLabel('Corn Flakes 250g')).toBe('Corn Flakes 250g');
    expect(repairLabel('Transport')).toBe('Transport');
  });

  it('restores a decimal point lost between two amounts', () => {
    const parsed = parse(['Sl Description Qty MRP Dis Amt Amount', '1 30002 2.0000 45.00 0 00 90.00', 'Green Chilli', 'Net Amount 90.00']);
    expect(parsed.items.map((item) => [item.name, item.quantity, item.unitPriceMinor, item.totalMinor])).toEqual([['Green Chilli', 2, 4500, 9000]]);
  });
});

describe('parseReceipt: a crumpled receipt read badly', () => {
  // Synthetic rows in the shape of a real, badly read scan: the item row is unreadable,
  // the labels are misspelt and some decimal points were read as spaces.
  const rows = [
    'SAMPLE FAMILY MART',
    'INVOICE DATE : 23-Oct-2026 12:39:49',
    'Anount',
    '6I Descrption',
    '1 30009 06100 90 00 0 00 S6,20',
    'Fresh Cunber Local',
    'Sub Tota 56.70',
    'Discount 0 00',
    'VAT 0.00',
    'Het Anounti 57 00',
    'Paid Amount 100 00',
    'Change Ansounti 43.00',
    'CASH 57.00',
  ];

  it('still finds the subtotal and the total, and leaves the unreadable item for the user', () => {
    const parsed = parse(rows);
    expect(parsed.subtotalMinor).toBe(5670);
    expect(parsed.totalMinor).toBe(5700);
    expect(parsed.discountMinor).toBe(0);
    expect(parsed.items.some((item) => /amount|total/i.test(item.name))).toBe(false);
  });

  it('fixes misspelt label words within one or two letters', () => {
    expect(repairLabel('Sub Tota 56.70')).toBe('Sub total 56.70');
    expect(repairLabel('Het Anounti 57 00')).toBe('Het amount 57 00');
    expect(repairLabel('Change Ansounti 43.00')).toBe('Change amount 43.00');
    expect(repairLabel('Discoun!:: 50.00')).toBe('discount 50.00');
    expect(repairLabel('Net Arnount: 57.00')).toBe('Net amount 57.00');
    expect(repairLabel('Sub To tal: 56.70')).toBe('subtotal 56.70');
    expect(repairLabel('Orange Juice 1L')).toBe('Orange Juice 1L');
    expect(repairLabel('Tomato')).toBe('Tomato');
    expect(repairLabel('Coconut')).toBe('Coconut');
    expect(repairLabel('Potato')).toBe('Potato');
  });

  it.each(['Discount:', 'Discoun:', 'Discoun!::', 'Discounl;:'])('reads the discount when its label is printed as "%s"', (label) => {
    for (const subtotalLabel of ['Sub-Total:', 'Sub T tal:']) {
      const parsed = parse([
        'SAMPLE FAMILY MART',
        'Sl Description Qty MRP Dis Amt Amount',
        '1 30001 1.1500 55.00 0.00 63.25',
        'Onion Big',
        '2 30002 1.0000 790.00 50.00 790.00',
        'Milk Powder 1kg',
        `${subtotalLabel} 853.25`,
        `${label} 50.00`,
        'VAT: 0.00',
        'Net Amount: 803.00',
        'Paid Amount: 0.00',
        'Change Amount: 0.00',
        'CITY BANK 803.00',
      ]);
      expect(parsed.items.map((item) => [item.name, item.totalMinor])).toEqual([
        ['Onion Big', 6325],
        ['Milk Powder 1kg', 79000],
      ]);
      expect([parsed.subtotalMinor, parsed.discountMinor, parsed.totalMinor]).toEqual([85325, 5000, 80300]);
    }
  });

  it('reads amounts with another currency beside the digits', () => {
    const receipt = parse(['Corner Cafe', 'Coffee $4.50', 'Bagel $3.25', 'Subtotal $7.75', 'Total $7.75']);
    expect(receipt.items.map((item) => item.totalMinor)).toEqual([450, 325]);
    expect([receipt.subtotalMinor, receipt.totalMinor]).toEqual([775, 775]);
    expect(parse(['Shop', 'Tea €2.00', 'Total 2.00 EUR']).totalMinor).toBe(200);
  });
});
