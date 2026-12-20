import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/** P8.1 "Make empty states compact and useful" (docs/product-evolution-plan.md), as far as source can show. */
describe('Compact, actionable empty states (P8.1)', () => {
  const root = join(__dirname, '..', '..');
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const stateView = read('src/components/state-view.tsx');
  const transactions = read('src/features/transactions/transactions-screen.tsx');
  const limits = read('src/features/limits/limits-screen.tsx');
  const working = read('src/features/insights/working-screen.tsx');

  it('keeps the shared message state compact', () => {
    expect(stateView).toContain('<Icon source={icon} size={40}');
    const container = stateView.slice(stateView.indexOf('  container: {'), stateView.indexOf('  title: {'));
    expect(container).toContain('gap: 8');
    expect(container).toContain('paddingHorizontal: 24');
    expect(stateView).toContain('maxWidth: 380');
  });

  it('gives the empty Transactions list the one next step', () => {
    const empty = transactions.slice(transactions.indexOf('transactions.empty.title'), transactions.indexOf('transactions.noMatch.title'));
    expect(empty).toContain('testID="transactions-empty"');
    expect(empty).toContain('testID="transactions-empty-add"');
    expect(empty).toContain("openQuickAdd('expense')");
    expect(empty).toContain("t('home.empty.action')");
  });

  it('gives Limits and the working list one line of body text', () => {
    expect(limits).toContain("body={t('limits.empty.body')}");
    expect(working).toContain("body={t('working.empty.body')}");
  });

  it('keeps every empty-state string short and present in both languages', () => {
    const keys = [
      'transactions.empty.title',
      'transactions.empty.body',
      'limits.empty',
      'limits.empty.body',
      'working.empty',
      'working.empty.body',
    ] as const;
    for (const key of keys) {
      expect(en[key].length).toBeGreaterThan(3);
      expect(bn[key].length).toBeGreaterThan(3);
    }
    expect(en['limits.empty.body'].length).toBeLessThanOrEqual(72);
    expect(en['working.empty.body'].length).toBeLessThanOrEqual(40);
  });
});
