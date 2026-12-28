import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/** UX-011, UX-012 and UX-023 (docs/ux-audit-implementation-spec.md), as far as source can show. */
describe('Capture hub and Transactions actions (PR 4)', () => {
  const root = join(__dirname, '..', '..');
  const sheet = readFileSync(join(root, 'src', 'features', 'capture', 'capture-sheet.tsx'), 'utf8');
  const transactions = readFileSync(join(root, 'src', 'features', 'transactions', 'transactions-screen.tsx'), 'utf8');

  it('keeps every action, the two everyday ones first and the places to open last (D-295)', () => {
    const between = (from: string, to: string) => sheet.slice(sheet.indexOf(from), sheet.indexOf(to));
    const keys = (source: string) => [...source.matchAll(/key: '([a-z-]+)'/g)].map((match) => match[1]);
    expect(keys(between('const record:', 'const more:'))).toEqual(['quick-add', 'income']);
    expect(keys(between('const more:', 'const manage:'))).toEqual(['scan', 'invoice', 'full-entry']);
    expect(keys(between('const manage:', 'const today'))).toEqual(['shopping', 'bill', 'pocket', 'baki']);
  });

  it('gives every row equal columns that fill the width, never wrapping tiles (D-281, D-295)', () => {
    expect(sheet).not.toContain('flexWrap');
    expect(sheet).not.toContain("width: '33");
  });

  it('puts what loads after opening above the fixed tiles, so nothing under the thumb moves (D-295)', () => {
    const order = ['testID="capture-resume"', 'testID="capture-group-presets"', 'testID="capture-group-record"', 'testID="capture-group-capture"', 'testID="capture-group-manage"', 'testID="capture-voice"'];
    const at = order.map((id) => sheet.indexOf(id));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('keeps Voice reachable as a quiet last row, not a banner', () => {
    expect(sheet).toContain("goTo('/voice')");
    expect(sheet).not.toContain('featureColors');
  });

  it('has no duplicate Add FAB on Transactions', () => {
    expect(transactions).not.toContain('FAB');
    expect(transactions).not.toContain('transactions-add');
    expect(transactions).toContain('testID="transactions-screen"');
  });

  it('localizes every new Capture string in English and Bangla', () => {
    const keys = [
      'quick.group.manage',
      'quick.tile.invoice',
      'quick.tile.invoice.sub',
      'quick.tile.voice',
      'quick.tile.voice.sub',
      'quick.tile.full',
      'quick.tile.full.sub',
    ] as const;
    for (const key of keys) {
      expect(en[key].length).toBeGreaterThan(0);
      expect(bn[key].length).toBeGreaterThan(0);
    }
  });
});
