import {
  splitAmount,
  MAX_AMOUNT_MINOR,
  formatAmount,
  formatAmountForInput,
  parseAmountToMinor,
  sumMinor,
  toAsciiDigits,
  toBengaliDigits,
  type MoneyFormat,
} from '@/domain/money/money';

const EN: MoneyFormat = { language: 'en', symbol: '৳', currency: 'BDT' };
const BN: MoneyFormat = { language: 'bn', symbol: '৳', currency: 'BDT' };

describe('parseAmountToMinor', () => {
  it.each([
    ['1200', 120000],
    ['1,200.50', 120050],
    ['1,00,000', 10000000],
    ['0.05', 5],
    ['12.5', 1250],
    ['৳ 1,200.00', 120000],
    ['১২০০', 120000],
    ['১,২০০.৫০', 120050],
    ['1200 taka', 120000],
    ['Tk. 350', 35000],
    ['BDT 99.99', 9999],
    ['-0.25', -25],
    ['+15', 1500],
    ['0', 0],
    ['-0', 0],
  ])('reads %p as %p poisha', (input, expected) => {
    expect(parseAmountToMinor(input)).toBe(expected);
  });

  it.each(['', ' ', 'abc', '12.345', '1.2.3', '12a', '.50', '1e3', '--5', '1 200 x'])('rejects %p', (input) => {
    expect(parseAmountToMinor(input)).toBeNull();
  });

  it('has no floating-point drift on values that binary floats cannot hold', () => {
    expect(parseAmountToMinor('0.29')).toBe(29);
    expect(parseAmountToMinor('1.15')).toBe(115);
    expect(parseAmountToMinor('4.35')).toBe(435);
    expect(parseAmountToMinor('1005.01')).toBe(100501);
  });

  it('enforces the maximum amount', () => {
    expect(parseAmountToMinor('999999999.99')).toBe(MAX_AMOUNT_MINOR);
    expect(parseAmountToMinor('1000000000')).toBeNull();
  });
});

describe('formatAmount', () => {
  it.each([
    [0, '৳0'],
    [5, '৳0.05'],
    [120000, '৳1,200'],
    [120050, '৳1,200.50'],
    [10000000, '৳1,00,000'],
    [1234567890, '৳1,23,45,678.90'],
    [99900, '৳999'],
    [-2500, '−৳25'],
  ])('formats %p as %p in English', (minor, expected) => {
    expect(formatAmount(minor, EN)).toBe(expected);
  });

  it('uses Bengali digits and the same grouping in Bangla', () => {
    expect(formatAmount(10000050, BN)).toBe('৳১,০০,০০০.৫০');
    expect(formatAmount(120000, BN)).toBe('৳১,২০০');
  });

  it('can omit the symbol and force the fraction', () => {
    expect(formatAmount(120000, EN, { symbol: false, alwaysShowFraction: true })).toBe('1,200.00');
  });

  it('rejects non-integer poisha', () => {
    expect(() => formatAmount(12.5, EN)).toThrow(RangeError);
  });

  it('round-trips through the input format', () => {
    for (const minor of [0, 5, 99, 100, 120050, 10000000, MAX_AMOUNT_MINOR, -25]) {
      expect(parseAmountToMinor(formatAmountForInput(minor))).toBe(minor);
    }
    expect(formatAmountForInput(120050)).toBe('1200.50');
  });
});

describe('digits and sums', () => {
  it('converts digits both ways', () => {
    expect(toAsciiDigits('০১২৩৪৫৬৭৮৯ টাকা')).toBe('0123456789 টাকা');
    expect(toBengaliDigits('Tk 1,250.75')).toBe('Tk ১,২৫০.৭৫');
  });

  it('sums integers and refuses an unsafe result', () => {
    expect(sumMinor([120000, 9500, -2500])).toBe(127000);
    expect(sumMinor([])).toBe(0);
    expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });
});

describe('splitAmount', () => {
  it('splits a formatted amount around the taka sign and joins back to the same text', () => {
    for (const text of [formatAmount(-25_050, EN), `+${formatAmount(1_955_000, EN, { alwaysShowFraction: true })}`, formatAmount(1_00_000_00, BN), '৳ ••••']) {
      const parts = splitAmount(text, '৳');
      expect(parts.symbol).toBe('৳');
      expect(`${parts.sign}${parts.symbol}${parts.value}`).toBe(text);
    }
    expect(splitAmount(formatAmount(-25_050, EN), '৳')).toEqual({ sign: '−', symbol: '৳', value: '250.50' });
    expect(splitAmount('—', '৳')).toEqual({ sign: '', symbol: '', value: '—' });
  });
});
