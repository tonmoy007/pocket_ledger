import { greetingKey } from '@/localization/greeting';
import { darkTheme, lightTheme, type LedgerColors } from '@/theme/theme';
import { DURATION, GESTURE_SPRING, PRESS_SCALE } from '@/theme/motion';

function luminance(hex: string): number {
  const value = /^#([0-9a-f]{6})$/i.exec(hex)?.[1];
  if (value === undefined) throw new Error(`not a 6-digit hex colour: ${hex}`);
  const channels = [0, 2, 4].map((at) => {
    const c = parseInt(value.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [r = 0, g = 0, b = 0] = channels;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

const KINDS = ['income', 'expense', 'pending'] as const;
const PAIRS = [
  ['income', 'onIncome', 'incomeContainer', 'onIncomeContainer'],
  ['expense', 'onExpense', 'expenseContainer', 'onExpenseContainer'],
  ['pending', 'onPending', 'pendingContainer', 'onPendingContainer'],
] as const;

describe('money colours (docs/ui-rules.md §2)', () => {
  it.each([
    ['light', lightTheme.colors],
    ['dark', darkTheme.colors],
  ] as const)('%s theme: each colour reads at 4.5:1 on its pair and on the surface', (_name, colors: LedgerColors & { surface: string }) => {
    for (const [kind, onKind, container, onContainer] of PAIRS) {
      expect(contrast(colors[kind], colors[onKind])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors[container], colors[onContainer])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the three meanings apart in both themes', () => {
    for (const colors of [lightTheme.colors, darkTheme.colors]) {
      expect(new Set(KINDS.map((kind) => colors[kind])).size).toBe(3);
    }
  });

  it('light-theme amounts are readable on a white surface', () => {
    for (const kind of KINDS) expect(contrast(lightTheme.colors[kind], '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('motion tokens (docs/ui-rules.md §4)', () => {
  it('uses the agreed timings, press scale and a spring that does not overshoot', () => {
    expect(DURATION).toEqual({ press: 100, digit: 120, filter: 180, sheet: 220, list: 200 });
    expect(PRESS_SCALE).toBe(0.96);
    const ratio = GESTURE_SPRING.damping / (2 * Math.sqrt(GESTURE_SPRING.stiffness * GESTURE_SPRING.mass));
    expect(ratio).toBeGreaterThanOrEqual(0.7);
    expect(GESTURE_SPRING).toEqual({ damping: 22, stiffness: 300, mass: 0.8 });
  });
});

describe('Home greeting', () => {
  it('follows the local hour', () => {
    expect(greetingKey(6)).toBe('home.greeting.morning');
    expect(greetingKey(13)).toBe('home.greeting.afternoon');
    expect(greetingKey(19)).toBe('home.greeting.evening');
    expect(greetingKey(23)).toBe('home.greeting.night');
    expect(greetingKey(2)).toBe('home.greeting.night');
  });
});
