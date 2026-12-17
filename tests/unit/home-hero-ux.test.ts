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

  it('draws the big figure with a raised, muted symbol and smaller paisa, read as one string', () => {
    const amount = source.slice(source.indexOf('function HeroAmount'), source.indexOf('export function QuickActions'));
    expect(card).toContain('<HeroAmount');
    expect(amount).toContain('accessible accessibilityLabel={spoken} testID="home-balance-value"');
    expect(amount).toContain('styles.amountUnit');
    expect(amount).toContain('styles.amountFraction');
  });

  it('puts the opening-balance action right under the figure as a ghost chip', () => {
    const figure = card.indexOf('<HeroAmount');
    const chip = card.indexOf('testID="home-opening-balance"');
    expect(chip).toBeGreaterThan(figure);
    expect(chip).toBeLessThan(card.indexOf('<HeroRangeSwitch'));
    expect(card).not.toContain('mode="contained" buttonColor');
    expect(card).toMatch(/mode="outlined"\s+icon="wallet-plus-outline"/);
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
