import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/** UX-011, UX-012 and UX-023 (docs/ux-audit-implementation-spec.md), as far as source can show. */
describe('Capture hub and Transactions actions (PR 4)', () => {
  const root = join(__dirname, '..', '..');
  const sheet = readFileSync(join(root, 'src', 'features', 'capture', 'capture-sheet.tsx'), 'utf8');
  const transactions = readFileSync(join(root, 'src', 'features', 'transactions', 'transactions-screen.tsx'), 'utf8');

  it('groups Capture actions by task in order: Record, Capture, Assist, then Manage', () => {
    const keys = ['record', 'capture', 'assist', 'manage'].map((key) => sheet.indexOf(`key: '${key}'`));
    expect(keys.every((index) => index >= 0)).toBe(true);
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
    for (const label of ['quick.group.record', 'quick.group.capture', 'quick.group.assist', 'quick.group.manage']) {
      expect(sheet).toContain(label);
    }
    for (const tile of ['quick-add', 'income', 'full-entry', 'scan', 'invoice', 'voice', 'bill', 'pocket', 'baki', 'shopping']) {
      expect(sheet).toContain(`key: '${tile}'`);
    }
  });

  it('keeps Voice reachable in Assist but no longer as a prominent banner on top', () => {
    const voice = sheet.indexOf("key: 'voice'");
    const assist = sheet.indexOf("key: 'assist'");
    const record = sheet.indexOf("key: 'record'");
    expect(voice).toBeGreaterThan(assist);
    expect(assist).toBeGreaterThan(record);
    expect(sheet).not.toContain('featureColors');
    expect(sheet).not.toContain('styles.voice');
  });

  it('has no duplicate Add FAB on Transactions', () => {
    expect(transactions).not.toContain('FAB');
    expect(transactions).not.toContain('transactions-add');
    expect(transactions).toContain('testID="transactions-screen"');
  });

  it('localizes every new Capture string in English and Bangla', () => {
    const keys = [
      'quick.group.record',
      'quick.group.capture',
      'quick.group.assist',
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
