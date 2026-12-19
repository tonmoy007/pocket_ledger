import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/** UX-016, UX-028 and UX-029 (docs/ux-audit-implementation-spec.md), as far as source can show. */
describe('Accessibility and localization pass (PR 5)', () => {
  const root = join(__dirname, '..', '..');
  const entry = readFileSync(join(root, 'src', 'features', 'transactions', 'entry-screen.tsx'), 'utf8');
  const hero = readFileSync(join(root, 'src', 'features', 'dashboard', 'home-hero.tsx'), 'utf8');
  const sheet = readFileSync(join(root, 'src', 'features', 'capture', 'capture-sheet.tsx'), 'utf8');

  it('offers a date picker in entry and shows the localized date on the field', () => {
    expect(entry).toContain("import DateTimePicker");
    expect(entry).toContain("testID=\"entry-date\"");
    expect(entry).toContain('formatDate(form.date, language)');
    expect(entry).toContain('<DateTimePicker');
    expect(entry).toContain('makeLocalDate(picked.getFullYear()');
    const dateField = entry.slice(entry.indexOf('testID="entry-date"') - 400, entry.indexOf('testID="entry-date"') + 500);
    expect(dateField).toContain('<Button');
    expect(dateField).not.toContain('<TextInput');
  });

  it('keeps the Bangla Home quick action a single short word that can shrink to fit', () => {
    expect(bn['home.action.add']).toBe('যোগ');
    expect(hero).toContain('adjustsFontSizeToFit');
    expect(hero).toContain('minimumFontScale={0.8}');
  });

  it('shortens the Capture bill label so it no longer clips', () => {
    expect(en['quick.tile.bill.sub']).toBe('Due dates');
    expect(bn['quick.tile.bill.sub']).toBe('বিলের তারিখ');
    expect(sheet).toContain('adjustsFontSizeToFit');
  });
});
