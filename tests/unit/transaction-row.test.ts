import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('transaction row', () => {
  const source = readFileSync(join(__dirname, '../../src/features/transactions/transactions-screen.tsx'), 'utf8');
  const row = source.slice(source.indexOf('export function TransactionRow'), source.indexOf('const styles'));

  it('flushes rows inside already padded sections and keeps the list inset', () => {
    expect(row).toContain('flush ? null : styles.rowCard');
    expect(source).toMatch(/rowCard: \{\n\s+marginHorizontal: 16,/);
    for (const file of ['dashboard/dashboard-screen.tsx', 'reports/reports-screen.tsx', 'insights/working-screen.tsx', 'insights/ask-box.tsx']) {
      expect(readFileSync(join(__dirname, '../../src/features', file), 'utf8')).toContain('flush');
    }
  });

  it('gives every source an icon and shows the entry type with an arrow', () => {
    expect(row).toContain('source={SOURCE_ICON[item.source]}');
    expect(readFileSync(join(__dirname, '../../src/features/transactions/detail-screen.tsx'), 'utf8')).toContain(
      "manual: 'file-edit-outline'",
    );
    expect(row).toContain("expense ? 'arrow-top-right' : 'arrow-bottom-left'");
    expect(row).toContain('styles.type');
  });

  it('shows the category as a badge and keeps the full source line for screen readers', () => {
    expect(row).toContain('styles.categoryBadge');
    expect(row).toContain('{category}');
    expect(row).not.toContain('{details.join(\' · \')}');
    expect(row).not.toMatch(/details\.join\(' · '\)/);
    expect(row).toContain('const details = [sourceLabel, others === 0 ? category :');
    expect(row).toContain("details.join(', ')");
    expect(row).toContain("{extras.join(' · ')}");
  });

  it('insets the divider on both sides', () => {
    const divider = /divider: \{([\s\S]*?)\n  \},/.exec(source)?.[1] ?? '';
    expect(divider).toContain('marginLeft: 68');
    expect(divider).toContain('marginRight: 12');
  });
});
