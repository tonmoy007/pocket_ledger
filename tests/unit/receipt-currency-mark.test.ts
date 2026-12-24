import { foreignCurrencyMark } from '@/domain/receipt/currency-mark';

describe('a receipt in another currency', () => {
  it('names the mark printed beside a number', () => {
    expect(foreignCurrencyMark('Coffee $4.50\nTotal $4.50', 'BDT')).toBe('$');
    expect(foreignCurrencyMark('TOTAL USD 12.00', 'BDT')).toBe('USD');
    expect(foreignCurrencyMark('Net ₹ 310.00', 'BDT')).toBe('₹');
    expect(foreignCurrencyMark('Total Tk. 310.00', 'USD')).toBe('Tk.');
    expect(foreignCurrencyMark('Total 310.00 TK', 'USD')).toBe('TK');
    expect(foreignCurrencyMark('Total Tk310.00', 'USD')).toBe('Tk');
    expect(foreignCurrencyMark('মোট ৳৩১০.০০', 'USD')).toBe('৳');
  });

  it('says nothing for the ledger’s own mark, a shared mark or no mark', () => {
    expect(foreignCurrencyMark('Total $4.50', 'CAD')).toBeNull();
    expect(foreignCurrencyMark('Total Rs. 450', 'NPR')).toBeNull();
    expect(foreignCurrencyMark('Total Tk 450 (USD 3.67)', 'BDT')).toBeNull();
    expect(foreignCurrencyMark('Total 450.00\nThank you', 'BDT')).toBeNull();
    // Letters inside words and marks away from a number.
    expect(foreignCurrencyMark('CADBURY 5 STAR\nFORM 12\nWe accept USD', 'BDT')).toBeNull();
  });
});
