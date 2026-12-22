import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * P8.6 follow-up: the selected tab's filled pill is 52 dp inside the 64 dp bar with 6 dp gaps.
 * `PressableScale` already stretches the pressable in the row (styles.pressable `flex: 1`); a
 * second `flex: 1` on the inner View overrode `height: 52` and stretched the fill to the pill's
 * whole height, touching its border.
 */
describe('pill tab bar', () => {
  const source = readFileSync(join(__dirname, '../../src/features/navigation/pill-tab-bar.tsx'), 'utf8');
  const tab = /tab: \{([\s\S]*?)\n  \},/.exec(source)?.[1] ?? '';

  it('reads the tab style block', () => {
    expect(tab).toContain('height: 52');
    expect(tab).toContain('borderRadius: 26');
  });

  it('fills the cell width without letting flex stretch the height', () => {
    expect(tab).toContain("width: '100%'");
    expect(tab).not.toMatch(/\bflex\s*:/);
  });

  it('keeps the four tabs in the agreed order and the separate capture button', () => {
    const home = source.indexOf("{ route: 'index'");
    const transactions = source.indexOf("{ route: 'transactions'");
    const plan = source.indexOf("{ route: 'plan'");
    const reports = source.indexOf("{ route: 'reports'");
    expect(home).toBeGreaterThan(-1);
    expect(home).toBeLessThan(transactions);
    expect(transactions).toBeLessThan(plan);
    expect(plan).toBeLessThan(reports);
    expect(source).toContain('testID="tab-capture"');
    expect(source).toContain("label: 'tabs.entries'");
  });

  it('keeps a long tab label inside the rounded pill', () => {
    const label = /tabLabel: \{([\s\S]*?)\n  \},/.exec(source)?.[1] ?? '';
    expect(label).toContain('fontSize: 10');
    expect(label).toContain('lineHeight: 14');
    expect(label).toContain("textAlign: 'center'");
    expect(label).not.toContain('paddingHorizontal');
    expect(source).toContain('maxFontSizeMultiplier={1}');
  });
});
