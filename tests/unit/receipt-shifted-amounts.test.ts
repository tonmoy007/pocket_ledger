import { parseReceipt } from '@/domain/receipt/parse-receipt';

const HEAD = 'SI Description | Qty | MRP | Dis Amt | Amount';
const parse = (...lines: string[]) =>
  parseReceipt(
    lines.map((line) => ({ cells: line.split(' | '), text: line.split(' | ').join(' ') })),
    { today: '2026-12-27' },
  );
const first = (...lines: string[]) => parse(HEAD, ...lines).items[0];

describe('a line whose amount was lost and the number before it taken', () => {
  it('sees that the "amount" is the retail price printed below', () => {
    expect(first('3 20035 | 0.3550 | 145.00', 'Local Ginger', 'Act. MRP= 145.00')).toMatchObject({
      quantity: 0.355, unitPriceMinor: 14500, totalMinor: 5148, needsReview: true, totalSuggested: true,
    });
  });

  it('never leaves an amount of zero unmarked', () => {
    expect(first('5 20037 | 2.0000 | 0.00', 'Cabbage', 'Act. MRP= 40.00')).toMatchObject({ totalMinor: 8000, needsReview: true, totalSuggested: true });
    expect(first('5 20037 | 2.0000 | 0.00', 'Cabbage')).toMatchObject({ totalMinor: 0, needsReview: true });
  });

  it('leaves a single piece at its retail price alone', () => {
    expect(first('4 20038 | 1.0000 | 45.00 | 0.00 | 45.00', 'Wafer', 'Act. MRP= 45.00')).toMatchObject({ totalMinor: 4500, needsReview: false });
  });

  it('uses an amount that landed on a row of its own, and shows both rows on the photo', () => {
    const parsed = parse(HEAD, '4 A612345678 | 1.0000 | 45.00 | 0.00', '45.00', 'Nut Wafer 11.9gm 2 Finger (Local)', 'Act. MRP= 45.00');
    expect(parsed.items).toEqual([{ name: 'Nut Wafer 11.9gm 2 Finger (Local)', quantity: 1, unitPriceMinor: 4500, totalMinor: 4500, needsReview: false }]);
    expect(parsed.itemRows).toEqual([[1, 2, 3]]);
    expect(parsed.unreadRows).toEqual([]);
  });

  it('marks an unconfirmed amount larger than the whole receipt', () => {
    expect(parse(HEAD, 'Wafer 10 40,181.00', 'Net Amount: 500.00').items[0]).toMatchObject({ needsReview: true });
  });
});

describe('the shop name printed again at the bottom', () => {
  const shop = (...lines: string[]) => parse(...lines.slice(0, 2), HEAD, '1 20035 | 1.0000 | 35.00 | 0.00 | 35.00', 'Lettuce', 'Net Amount: | 35.00', ...lines.slice(2)).merchant;

  it('replaces a damaged logo when it is whole, and is ignored when it is damaged itself', () => {
    expect(shop('ETOP', 'SUNDAV MART', 'Thank you for shopping at TOPS SUNDAY MART')).toBe('TOPS SUNDAY MART');
    expect(shop('TOPS', 'SUNDAY MART', 'Thank you for shopping at TOPS SUNDAY MAD')).toBe('TOPS SUNDAY MART');
  });
});
