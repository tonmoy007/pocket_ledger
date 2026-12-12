import { darkTheme, featureColors, inverseAccents, lightTheme } from '@/theme/theme';

// WCAG 2.1 contrast, for hex (#RRGGBB) and Paper's opaque rgb()/rgba() strings.
function channels(color: string): [number, number, number] {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*1)?\)$/.exec(color);
  const parts = hex ? hex.slice(1).map((part) => parseInt(part, 16)) : rgb ? rgb.slice(1).map(Number) : null;
  if (parts === null || parts.length !== 3) throw new Error(`unreadable colour ${color}`);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}
function luminance(color: string): number {
  const [r, g, b] = channels(color).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

describe.each([
  ['light', lightTheme],
  ['dark', darkTheme],
])('%s theme', (_name, theme) => {
  const feature = featureColors(theme);

  it('draws featured blocks with readable text and money colours', () => {
    expect(contrast(feature.onSurface, feature.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(feature.income, feature.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(feature.expense, feature.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(feature.onAction, feature.action)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps toast accents readable on the inverse surface', () => {
    const accents = inverseAccents(theme);
    for (const accent of [accents.income, accents.expense, accents.error]) {
      expect(contrast(accent, theme.colors.inverseSurface)).toBeGreaterThanOrEqual(3);
    }
  });
});

it('does not draw a bright block on the dark theme', () => {
  expect(luminance(featureColors(darkTheme).surface)).toBeLessThan(0.1);
});

it('uses the brand teal, not Paper’s purple, for inverse primary', () => {
  expect(lightTheme.colors.inversePrimary).toBe(darkTheme.colors.primary);
  expect(darkTheme.colors.inversePrimary).toBe(lightTheme.colors.primary);
});
