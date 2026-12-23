import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { currencySymbolSchema, DEFAULT_CURRENCY, SYMBOL_PRESETS, symbolPrefix } from '@/domain/money/currency';
import { formatAmount, splitAmount } from '@/domain/money/money';
import { defaultSettings, resolveSettings } from '@/domain/settings/settings';
import { bn } from '@/localization/bn';
import { en } from '@/localization/en';
import { formatCompactAmount } from '@/localization/format';
import { createSettingsService } from '@/services/settings-service';
import { useSettingsStore } from '@/stores/settings-store';

const NBSP = '\u00a0';

describe('currency symbol rules', () => {
  it('accepts every preset and short words or signs, trimmed', () => {
    for (const symbol of [...SYMBOL_PRESETS, 'Tk.', '$', 'Rs', 'US$']) expect(currencySymbolSchema.parse(symbol)).toBe(symbol);
    expect(currencySymbolSchema.parse('  Tk ')).toBe('Tk');
  });

  it('refuses anything that could read as part of the number, and long text', () => {
    for (const symbol of ['', ' ', '.', '-', '−', '+', ',', '•', '5', '৫', 'T5', 'T k', '.Tk', 'T-k', 'Takas', '\n']) {
      expect(currencySymbolSchema.safeParse(symbol).success).toBe(false);
    }
  });

  it('puts a no-break space after a word but not after a sign', () => {
    expect(symbolPrefix('৳')).toBe('৳');
    expect(symbolPrefix('US$')).toBe('US$');
    for (const word of ['Tk', 'Tk.', 'টাকা', 'BDT']) expect(symbolPrefix(word)).toBe(`${word}${NBSP}`);
  });
});

describe('amounts with a chosen symbol', () => {
  it('formats full and compact amounts in both languages', () => {
    expect(formatAmount(-12_500_050, { language: 'en', symbol: 'Tk' })).toBe(`−Tk${NBSP}1,25,000.50`);
    expect(formatAmount(12_500_050, { language: 'bn', symbol: 'টাকা' })).toBe(`টাকা${NBSP}১,২৫,০০০.৫০`);
    expect(formatCompactAmount(1_250_000, { language: 'en', symbol: 'Tk' })).toBe(`Tk${NBSP}12.5k`);
  });

  it('splits every preset back into sign, symbol and digits', () => {
    for (const symbol of SYMBOL_PRESETS) {
      const text = formatAmount(-25_050, { language: 'en', symbol });
      const parts = splitAmount(text, symbol);
      expect(parts).toMatchObject({ sign: '−', symbol });
      expect(parts.value.trim()).toBe('250.50');
      expect(parts.sign + parts.symbol + parts.value).toBe(text);
    }
  });
});

describe('currency setting', () => {
  beforeEach(() => useSettingsStore.setState({ ...defaultSettings('en'), hydrated: true }));

  it('falls back to taka for a damaged value or another currency code', () => {
    const defaults = defaultSettings('en');
    for (const currency of ['Tk', { code: 'USD', symbol: '$' }, { code: 'BDT', symbol: '12' }, { code: 'BDT' }]) {
      expect(resolveSettings({ currency }, defaults).currency).toEqual(DEFAULT_CURRENCY);
    }
  });

  it('writes first, then shows; a refused or failed change shows nothing new', async () => {
    const write = jest.fn(async () => undefined);
    const service = createSettingsService({ readAll: async () => ({}), write });
    await service.setCurrencySymbol(' Tk ');
    expect(write).toHaveBeenCalledWith('currency', { code: 'BDT', symbol: 'Tk' });
    expect(useSettingsStore.getState().currency).toEqual({ code: 'BDT', symbol: 'Tk' });

    await expect(service.setCurrencySymbol('12')).rejects.toThrow();
    expect(write).toHaveBeenCalledTimes(1);

    const failing = createSettingsService({ readAll: async () => ({}), write: () => Promise.reject(new Error('disk full')) });
    await expect(failing.setCurrencySymbol('BDT')).rejects.toThrow('disk full');
    expect(useSettingsStore.getState().currency.symbol).toBe('Tk');
  });
});

describe('no hard-coded symbol', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []));

  it('keeps ৳ out of screens and components, outside comments', () => {
    const root = join(__dirname, '../..');
    const found = [...files(join(root, 'src/features')), ...files(join(root, 'src/components')), ...files(join(root, 'app'))].filter((file) =>
      readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .includes('৳'),
    );
    expect(found).toEqual([]);
  });

  it('keeps ৳ out of the texts in both languages', () => {
    for (const dictionary of [en, bn]) expect(Object.values(dictionary).filter((text) => text.includes('৳'))).toEqual([]);
  });
});
