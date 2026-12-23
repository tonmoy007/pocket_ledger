import { AMOUNT_FONT_SIZE, AMOUNT_MIN_FONT_SIZE, amountFontSize } from '@/features/transactions/amount-size';

describe('entry amount font size', () => {
  it('keeps the full size before layout, when empty and for everyday amounts', () => {
    expect(amountFontSize('999999999.99', null, 1)).toBe(AMOUNT_FONT_SIZE);
    expect(amountFontSize('', 100, 1)).toBe(AMOUNT_FONT_SIZE);
    expect(amountFontSize('1250.50', 200, 1)).toBe(AMOUNT_FONT_SIZE);
  });

  it.each([1, 1.3, 2])('shrinks the longest amount to fit beside a wide symbol at font scale %s', (fontScale) => {
    const size = amountFontSize('999999999.99', 190, fontScale);
    expect(size).toBeLessThan(AMOUNT_FONT_SIZE);
    expect(size).toBeGreaterThanOrEqual(AMOUNT_MIN_FONT_SIZE);
    // Roboto Bold digits are about 0.58 em wide.
    expect(size * Math.min(fontScale, 1.4) * (11 * 0.58 + 0.3)).toBeLessThanOrEqual(190);
  });

  it('gives a narrower field a smaller size, down to a readable minimum', () => {
    expect(amountFontSize('123456789', 160, 1)).toBeLessThan(amountFontSize('123456789', 220, 1));
    expect(amountFontSize('9999999999999999', 60, 1)).toBe(AMOUNT_MIN_FONT_SIZE);
  });
});
