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

  it('keeps the four tabs and the separate capture button', () => {
    expect(source).toContain("{ route: 'index'");
    expect(source).toContain("{ route: 'transactions'");
    expect(source).toContain("{ route: 'reports'");
    expect(source).toContain("{ route: 'plan'");
    expect(source).toContain('testID="tab-capture"');
  });
});
