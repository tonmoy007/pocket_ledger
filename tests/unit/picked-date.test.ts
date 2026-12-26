import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

import { clampDate, dateShortcuts, fromPickerDate, toPickerDate } from '@/domain/date/picked-date';

describe('dates to and from the system date picker', () => {
  it('gives back the same calendar day', () => {
    for (const date of ['2026-12-09', '2028-02-29', '2027-01-01', '2026-03-29', '2026-10-25']) {
      expect(fromPickerDate(toPickerDate(date))).toBe(date);
    }
  });

  it('reads the day in the device time, at either end of the day', () => {
    expect(fromPickerDate(new Date(2026, 11, 9, 0, 0, 0))).toBe('2026-12-09');
    expect(fromPickerDate(new Date(2026, 11, 9, 23, 59, 59))).toBe('2026-12-09');
  });

  it('keeps a date inside its limits', () => {
    expect(clampDate('2026-12-09', null, null)).toBe('2026-12-09');
    expect(clampDate('2026-12-01', '2026-12-09', null)).toBe('2026-12-09');
    expect(clampDate('2026-12-10', null, '2026-12-09')).toBe('2026-12-09');
  });

  it('offers Today and Yesterday only where the limits allow them', () => {
    expect(dateShortcuts('2027-01-01', null, null)).toEqual([
      { key: 'today', date: '2027-01-01' },
      { key: 'yesterday', date: '2026-12-31' },
    ]);
    expect(dateShortcuts('2027-01-01', '2027-01-01', null).map((item) => item.key)).toEqual(['today']);
    expect(dateShortcuts('2027-01-01', null, '2026-12-31').map((item) => item.key)).toEqual(['yesterday']);
  });
});

/** D-245, as far as source can show: how the calendar looks and closes is checked on the phones. */
describe('one date control', () => {
  const src = join(__dirname, '..', '..', 'src');
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name));

  it('is the only place that uses the system picker', () => {
    const users = files.filter((name) => readFileSync(join(src, name), 'utf8').includes('@react-native-community/datetimepicker'));
    expect(users.map((name) => relative('.', name))).toEqual([join('components', 'date-picker.tsx')]);
  });

  it('shows a whole month on iPhone and saves only on Done', () => {
    const control = readFileSync(join(src, 'components', 'date-picker.tsx'), 'utf8');
    const sheet = control.slice(control.indexOf('function DatePickerBody'));
    expect(sheet).toContain('display="inline"');
    expect(sheet.match(/onPick\(/g)).toHaveLength(1);
    expect(sheet).toContain('testID="date-picker-done" onPress={() => onPick(draft)}');
  });

  it('never asks the user to type a date', () => {
    for (const name of ['localization/en.ts', 'localization/bn.ts']) expect(readFileSync(join(src, name), 'utf8')).not.toContain('YYYY-MM-DD)');
  });
});
