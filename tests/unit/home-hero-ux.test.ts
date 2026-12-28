import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/** UX-01a (docs/ux-audit-implementation-spec.md), as far as source text can show it. */
describe('Home top section follows UX-01a', () => {
  const source = readFileSync(join(__dirname, '..', '..', 'src', 'features', 'dashboard', 'home-hero.tsx'), 'utf8');
  const header = source.slice(source.indexOf('export function HomeHeader'), source.indexOf('function HeroRangeSwitch'));
  const card = source.slice(source.indexOf('export function HeroCard'), source.indexOf('export function QuickActions'));
  const actions = source.slice(source.indexOf('export function QuickActions'), source.indexOf('const styles'));

  it('keeps one quiet settings button in the header and moves the eye into the money card', () => {
    expect(header).toContain('testID="home-open-settings"');
    expect(header).not.toContain('mode="outlined"');
    expect(header).not.toContain('home-toggle-amounts');
    expect(header).toContain('testID="home-date"');
    expect(header).not.toContain('greeting');
    // The owner wants the date small, as it was under the greeting (D-289).
    expect(header).toContain('variant="bodySmall"');
    expect(card).toContain('testID="home-toggle-amounts"');
  });

  it('puts the range switch inside the card and the explanation behind the info icon', () => {
    expect(card).toContain('<HeroRangeSwitch');
    expect(card).toContain('information-outline');
    expect(card).toContain('<BottomSheet');
    expect(card).not.toContain('home-period-range');
  });

  it('drops the repeated spent-today pill, the per-tile captions and the period date row', () => {
    expect(source).not.toContain('home-today');
    expect(source).not.toContain('home-meter-');
    expect(source).not.toContain('home.hero.meter');
    expect(source).not.toContain('home.today.');
  });

  it('draws the big figure with a small, muted, baseline-aligned symbol and smaller paisa, read as one string', () => {
    const amount = source.slice(source.indexOf('function HeroAmount'), source.indexOf('export function QuickActions'));
    expect(card).toContain('<HeroAmount');
    expect(amount).toContain('accessible accessibilityLabel={spoken} testID="home-balance-value"');
    expect(amount).toContain('styles.amountUnit');
    expect(amount).toContain('styles.amountFraction');
    expect(amount).toContain("parts.sign + parts.symbol === '' ? null :");
    expect(source).toContain("amount: { flexDirection: 'row', alignItems: 'baseline', gap: 4 }");
    expect(source).toContain('masked ? styles.amountCentered : null');
    expect(source).toContain('amountCentered: { alignItems: \'center\' }');
    expect(source).not.toMatch(/amountUnit: \{[^}]*marginTop/);
  });

  it('keeps a negative sign with the small taka symbol in MoneyText', () => {
    const moneyText = readFileSync(join(__dirname, '..', '..', 'src', 'components', 'money-text.tsx'), 'utf8');
    const body = moneyText.slice(moneyText.indexOf('return ('), moneyText.indexOf('const styles'));
    expect(body).toMatch(/\{parts\.sign\}\s*\{parts\.symbol\}/);
    expect(body).toContain('styles.symbol');
    expect(body).toContain('maskedRow');
    expect(body).toContain('maskedEnd');
    expect(body).not.toContain('translateY');
    expect(moneyText).toContain("maskedRow: {\n    flexDirection: 'row',\n    alignItems: 'center',\n    gap: 4,\n  }");
  });

  it('keeps the opening-balance action out of the card, behind the info sheet', () => {
    expect(card).not.toContain('testID="home-opening-balance"');
    expect(card).toContain('testID="home-balance-sheet-action"');
    expect(card).not.toContain('setBalance');
  });

  it('shows the share bar only when the range has income', () => {
    expect(card).toMatch(/totals\.incomeMinor > 0 \? \(\s*<View style=\{styles\.share\} testID="home-hero-share">/);
  });

  it('has three quick actions, one word each, and no Voice tile', () => {
    expect(actions.match(/key: '/g)).toHaveLength(3);
    expect(actions).not.toContain('voice');
    expect(actions).not.toContain('.sub');
  });

  it('has short range labels and the new strings in both languages', () => {
    expect(en['home.period.week']).toBe('Week');
    expect(en['home.period.month']).toBe('Month');
    expect(bn['home.period.week']).toBe('সপ্তাহ');
    expect(bn['home.period.month']).toBe('মাস');
    for (const key of ['home.hero.spent', 'home.hero.spentShare', 'home.header.date', 'home.info.open'] as const) {
      expect(en[key].length).toBeGreaterThan(0);
      expect(bn[key].length).toBeGreaterThan(0);
    }
  });
});
