import { MD3DarkTheme, MD3LightTheme } from 'react-native-paper';

import { withAlpha } from '@/theme/color';
import { darkTheme, lightTheme } from '@/theme/theme';

describe('withAlpha', () => {
  it('sets the alpha of a six-digit hex colour', () => {
    expect(withAlpha('#0F766E', 0.25)).toBe('#0F766E40');
  });

  it('expands a three-digit hex colour', () => {
    expect(withAlpha('#fff', 1)).toBe('#ffffffFF');
  });

  it('replaces the alpha of an eight-digit hex colour', () => {
    expect(withAlpha('#0F766E80', 0)).toBe('#0F766E00');
  });

  it('sets the alpha of an rgba colour, as Paper MD3 writes them', () => {
    expect(withAlpha('rgba(73, 69, 79, 1)', 0.12)).toBe('rgba(73, 69, 79, 0.12)');
  });

  it('sets the alpha of an rgb colour', () => {
    expect(withAlpha('rgb(179,38,30)', 0.5)).toBe('rgba(179, 38, 30, 0.5)');
  });

  it('clamps the alpha to 0..1', () => {
    expect(withAlpha('#000000', 2)).toBe('#000000FF');
    expect(withAlpha('rgba(1, 2, 3, 1)', -1)).toBe('rgba(1, 2, 3, 0)');
  });

  it('returns an unknown format unchanged', () => {
    expect(withAlpha('transparent', 0.5)).toBe('transparent');
  });

  it('never yields the invalid "rgba(...)1F" form for any theme colour', () => {
    for (const theme of [lightTheme, darkTheme, MD3LightTheme, MD3DarkTheme]) {
      for (const value of Object.values(theme.colors)) {
        if (typeof value !== 'string') continue;
        const result = withAlpha(value, 0.12);
        expect(result).toMatch(/^(#[0-9A-Fa-f]{8}|rgba\(\d+, \d+, \d+, [\d.]+\)|transparent)$/);
      }
    }
  });
});
