import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

const read = (...parts: string[]) => readFileSync(join(__dirname, '..', '..', 'src', 'features', ...parts), 'utf8');

/** PR 3b polish (docs/ux-audit-implementation-spec.md UX-015, UX-017 to UX-020), as far as source text can show it. */
describe('PR 3b polish', () => {
  it('UX-015: lets the entry row details wrap to a second line instead of cutting the source', () => {
    const source = read('transactions', 'transactions-screen.tsx');
    const row = source.slice(source.indexOf('export function TransactionRow'), source.indexOf('const styles'));
    expect(row).toContain('numberOfLines={2}');
    expect(row).not.toMatch(/numberOfLines=\{1\}[^>]*>\s*\{details\.join/);
  });

  it('UX-017: keeps the Pocket Check weekdays short and check-free, wrapping when a 411 dp screen cannot hold them whole', () => {
    const source = read('habit', 'plan-screen.tsx');
    const days = source.slice(source.indexOf('<View style={styles.days}>'), source.indexOf('testID="plan-pocket-now"'));
    expect(days).toContain('plan-pocket-day-');
    expect(days).toContain('style={styles.day}');
    expect(days).toContain('showSelectedCheck={false}');
    const style = source.slice(source.indexOf('  days: {'), source.indexOf('  dayText: {'));
    expect(style).toContain('flexWrap');
    expect(style).toContain('minWidth: 48');
  });

  it('UX-017: lays the weekly story day out the same way in Settings', () => {
    const source = read('settings', 'settings-screen.tsx');
    const days = source.slice(source.indexOf('<View style={styles.days}>'), source.indexOf("t('settings.saveError')"));
    expect(days).toContain('settings-story-day-');
    expect(days).toContain('style={styles.day}');
    expect(days).toContain('showSelectedCheck={false}');
    expect(source).toMatch(/days: \{ flexDirection: 'row', gap: 4 \}/);
  });

  it('UX-018: gives the AI info strip inner padding on every side', () => {
    const source = read('settings', 'ai-screen.tsx');
    expect(source).toMatch(/note: \{[^}]*padding: 12/);
    expect(source).not.toContain('<List.Icon icon="information-outline"');
  });

  it('UX-019: splits the Learned items empty state into a short title and a body', () => {
    const source = read('categories', 'learned-screen.tsx');
    expect(source).toContain("title={t('learned.emptyTitle')} body={t('learned.empty')}");
    for (const dict of [en, bn]) {
      expect(dict['learned.emptyTitle'].length).toBeLessThan(30);
      expect(dict['learned.emptyTitle']).not.toMatch(/[.।]$/);
    }
  });

  describe('UX-030: no + signs, − only where no word says the direction', () => {
    it('drops the signs from Home tiles and the big Net/Balance figure (formatter keeps − when negative)', () => {
      const source = read('dashboard', 'home-hero.tsx');
      expect(source).not.toContain('`+${');
      expect(source).not.toContain("signed('−'");
      expect(source).toContain('value: money(totals.expenseMinor)');
      expect(source).toContain('value: money(totals.incomeMinor)');
      expect(source).toContain('const value = rawValue;');
    });

    it('drops the sign from entry rows, detail and the entry preview', () => {
      expect(read('transactions', 'transactions-screen.tsx')).toContain('const amount = money(item.amountMinor);');
      expect(read('transactions', 'detail-screen.tsx')).toContain('const amount = money(transaction.amountMinor);');
      const entry = read('transactions', 'entry-screen.tsx');
      expect(entry).not.toContain("const sign = type === 'expense'");
      expect(entry).toContain('{moneyFormat.symbol}');
    });

    it('shows unsigned labels: summary tiles, day-header income, bills and reports received', () => {
      const transactions = read('transactions', 'transactions-screen.tsx');
      expect(transactions).toContain("value: money(summary.expenseMinor)");
      expect(transactions).toContain("value: money(summary.incomeMinor)");
      expect(transactions).toContain('value: money(net),');
      expect(transactions).not.toContain("{`+${money(section.incomeMinor)}`}");
      const bills = read('bills', 'home-bills.tsx');
      expect(bills).not.toContain('`−${money(');
      expect(bills).not.toContain('`+${money(');
      const reports = read('reports', 'reports-screen.tsx');
      expect(reports).not.toContain('`+${money(');
      expect(reports).toContain("value={money(totals.incomeMinor)}");
      expect(reports).toContain('return minor < 0 ? `−${money(-minor)}` : money(minor);');
    });

    it('drops the direction signs from the office working rows and keeps − on the day-header outflow', () => {
      const working = read('habit', 'today-working-screen.tsx');
      const onHand = working.slice(working.indexOf('const extras = ['), working.indexOf("t('today.working.onHand')"));
      expect(onHand).not.toContain('sign:');
      expect(onHand).not.toContain('value={`+ ${money(');
      expect(onHand).not.toContain('value={`− ${money(');
      // The Today's number sum keeps its arithmetic − and + (reserved, spent, add back).
      expect(working).toContain("value={`− ${money(number.reservedMinor)}`}");
      expect(working).toContain("value={`+ ${money(number.spentTodayMinor)}`}");
      expect(read('transactions', 'transactions-screen.tsx')).toContain('{`−${money(section.expenseMinor)}`}');
    });
  });
});
