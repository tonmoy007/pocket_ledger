import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import { keypadDisplay, keypadMinor, pressKey, type KeypadKey } from '@/domain/transaction/keypad';

const type = (keys: readonly KeypadKey[], start = '') => keys.reduce(pressKey, start);

describe('quick-add keypad', () => {
  it('builds an amount digit by digit and reads it in poisha', () => {
    expect(type(['2', '5', '0'])).toBe('250');
    expect(keypadMinor('250')).toBe(25_000);
    expect(type(['1', '2', '.', '5'])).toBe('12.5');
    expect(keypadMinor('12.5')).toBe(1_250);
    expect(keypadMinor('12.')).toBe(1_200);
  });

  it('starts a fraction with 0 and drops leading zeros', () => {
    expect(type(['.', '5'])).toBe('0.5');
    expect(type(['0', '0', '7'])).toBe('7');
    expect(keypadMinor('0.05')).toBe(5);
  });

  it('refuses a second point, a third decimal and amounts above the largest stored', () => {
    expect(type(['1', '.', '.', '2'])).toBe('1.2');
    expect(type(['9', '.', '9', '9', '9'])).toBe('9.99');
    const max = String(MAX_AMOUNT_MINOR / 100).split('.')[0] ?? '';
    expect(keypadMinor(type([...max].map((digit) => digit as KeypadKey)))).toBe(Math.floor(MAX_AMOUNT_MINOR / 100) * 100);
    expect(pressKey(max, '9')).toBe(max);
  });

  it('deletes the last key and treats nothing or zero as no amount', () => {
    expect(type(['4', '5', 'back'])).toBe('4');
    expect(pressKey('', 'back')).toBe('');
    expect(keypadMinor('')).toBeNull();
    expect(keypadMinor('0')).toBeNull();
    expect(keypadMinor('0.')).toBeNull();
  });
});

describe('keypad display', () => {
  it('groups the whole part and keeps the fraction as typed', () => {
    expect(keypadDisplay('', 'en')).toBe('0');
    expect(keypadDisplay('1250', 'en')).toBe('1,250');
    expect(keypadDisplay('125000.', 'en')).toBe('1,25,000.');
    expect(keypadDisplay('0.5', 'en')).toBe('0.5');
    expect(keypadDisplay('1250.75', 'bn')).toBe('১,২৫০.৭৫');
  });
});
