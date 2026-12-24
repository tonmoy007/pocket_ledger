import { createConverter, largestVanishing, parseRate, settleParts, type ConversionRate } from '@/domain/money/convert';
import { conversionsSince, rateSides } from '@/domain/money/currency-change';

const rate = (text: string, direction: ConversionRate['direction']) => parseRate(text, direction) as ConversionRate;

describe('parseRate', () => {
  it('reads plain numbers, commas and Bangla digits', () => {
    expect(parseRate(' 122.50 ', 'per_new')).toEqual({ direction: 'per_new', text: '122.5' });
    expect(parseRate('১২২.৫', 'per_new')?.text).toBe('122.5');
    expect(parseRate('1,250', 'per_new')?.text).toBe('1250');
    expect(parseRate('0.008163', 'per_old')?.text).toBe('0.008163');
    expect(parseRate('007.', 'per_old')?.text).toBe('7');
  });

  it('refuses nothing, zero, signs and too many decimals', () => {
    for (const text of ['', ' ', '0', '0.000', '-1', '+1', '1e3', '.5', '1.1234567', '1.2.3', 'abc', '1234567890']) expect(parseRate(text, 'per_new')).toBeNull();
  });
});

describe('createConverter', () => {
  it('divides or multiplies, rounding half up to a cent', () => {
    const toDollars = createConverter(rate('122.5', 'per_new'), 'USD');
    expect(toDollars.amount(12_250)).toBe(100);
    expect(toDollars.amount(45_678)).toBe(373); // 372.88
    expect(toDollars.amount(-45_678)).toBe(-373);
    const toTaka = createConverter(rate('122.5', 'per_old'), 'BDT');
    expect(toTaka.amount(1)).toBe(123); // 122.5
    expect(toTaka.amount(100)).toBe(12_250);
  });

  it('is exact where floating point is not', () => {
    expect(createConverter(rate('1.005', 'per_old'), 'USD').amount(100)).toBe(101); // 100.5; 1.005 * 100 is 100.49999999999999
    expect(createConverter(rate('0.333333', 'per_old'), 'USD').amount(99_999_999_999)).toBe(33_333_300_000);
  });

  it('gives whole yen', () => {
    const toYen = createConverter(rate('1.27', 'per_old'), 'JPY');
    expect(toYen.amount(12_345)).toBe(15_700); // 156.78
    expect(toYen.amount(1)).toBe(100);
  });

  it('never makes an amount disappear, but a difference may be zero', () => {
    const converter = createConverter(rate('122.5', 'per_new'), 'USD');
    expect([converter.amount(61), converter.difference(61)]).toEqual([1, 0]);
    expect([converter.amount(-1), converter.amount(0)]).toEqual([-1, 0]);
    expect(largestVanishing(converter)).toBe(61);
    expect(largestVanishing(createConverter(rate('2', 'per_old'), 'USD'))).toBe(0);
  });
});

describe('settleParts', () => {
  it('puts what is missing on the largest part, and takes from the largest that can give', () => {
    expect(settleParts([33, 33, 33], 100, 1)).toEqual([34, 33, 33]);
    expect(settleParts([1, 5, 2], 6, 1)).toEqual([1, 3, 2]);
    expect(settleParts([1, 2, 2], 3, 1)).toEqual([1, 1, 1]);
    expect(settleParts([], 5, 1)).toEqual([]);
  });

  it('never takes a part below the smallest amount', () => {
    expect(settleParts([1, 1, 1], 2, 1)).toEqual([1, 1, 1]);
  });
});

describe('conversion history', () => {
  const conversion = { at: '2026-12-10T06:00:00.000Z', from: 'BDT', to: 'USD', direction: 'per_new', rate: '122.5' } as const;

  it('applies to what was saved before it', () => {
    expect(conversionsSince([conversion], '2026-12-09T00:00:00.000Z')).toEqual([conversion]);
    expect(conversionsSince([conversion], '2026-12-11T00:00:00.000Z')).toEqual([]);
  });

  it('shows the rate the way it was typed', () => {
    expect(rateSides(conversion)).toEqual({ one: 'USD', other: 'BDT' });
    expect(rateSides({ ...conversion, direction: 'per_old' })).toEqual({ one: 'BDT', other: 'USD' });
  });
});
