import { parseReceipt } from '@/domain/receipt/parse-receipt';

const TODAY = '2026-03-10';
const parse = (texts: readonly string[]) => parseReceipt(texts.map((text) => ({ text, cells: [text] })), { today: TODAY });
const HEAD = ['EXAMPLE MART', 'Sl Description Qty MRP Dis Amt Amount'];
const line = (numbers: string) => parse([...HEAD, `1 30001 ${numbers}`, 'XYZ Onion Big', 'Act. MRP= 58.00', 'Sub-Total: 72.50', 'Net Amount: 72.50']);

/**
 * Quantity, price, discount, amount, with one number damaged in the ways a faded print is misread.
 * Whatever the damage, the line stays in the list and is never shown as if it had been read well.
 */
describe('a line with one damaged number', () => {
  it('reads an undamaged line without a mark', () => {
    expect(line('1.2500 58.00 0.00 72.50').items).toEqual([{ name: 'XYZ Onion Big', quantity: 1.25, unitPriceMinor: 5800, totalMinor: 7250, needsReview: false }]);
  });

  it.each([
    ['wrong digit in the quantity', '1.2800 58.00 0.00 72.50', 7250],
    ['wrong digit in the price', '1.2500 53.00 0.00 72.50', 7250],
    ['wrong digit in the amount', '1.2500 58.00 0.00 12.50', 1250],
  ])('keeps it as read: %s', (_, numbers, totalMinor) => {
    const parsed = line(numbers);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({ name: 'XYZ Onion Big', totalMinor, needsReview: true });
    expect(parsed.items[0]?.totalSuggested).toBeUndefined();
    expect(parsed.unreadRows).toEqual([]);
  });

  it.each([
    ['amount not read', '1.2500 58.00 0.00'],
    ['lost decimal point in the amount', '1.2500 58.00 0.00 7250'],
    ['lost decimal point and a wrong digit', '1.2500 58.00 0.00 7260'],
    ['amount in three pieces', '1.2500 58.00 0.00 7 2 50'],
    ['amount with a stray mark', '1.2500 58.00 0.00 7?.50'],
    ['amount with a stray dot', '1.2500 58.00 0.00 72.50.'],
    ['amount with a comma for the point', '1.2500 58.00 0.00 72,5U'],
  ])('suggests quantity × price, marked: %s', (_, numbers) => {
    expect(line(numbers).items).toEqual([{ name: 'XYZ Onion Big', quantity: 1.25, unitPriceMinor: 5800, totalMinor: 7250, needsReview: true, totalSuggested: true }]);
  });

  it('never takes the discount for the unit price', () => {
    for (const numbers of ['1.2500 58.00 0.00', '1.25O0 58.00 0.00 72.50', '58.00 0.00 72.50']) {
      expect(line(numbers).items.filter((item) => item.unitPriceMinor === 0)).toEqual([]);
    }
  });
});
