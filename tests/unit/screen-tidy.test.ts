import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { leadingFigure } from '@/domain/transaction/transaction-query';
import { dayMonth } from '@/features/bills/bill-text';
import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

const read = (...parts: string[]) => readFileSync(join(__dirname, '..', '..', 'src', ...parts), 'utf8');

/** D-280 to D-283, as far as source and pure rules can show them. */
describe('tidier Transactions, Plan and Home', () => {
  it('leads the totals card with Net only when money went both ways (D-283)', () => {
    expect(leadingFigure({ expenseMinor: 100, incomeMinor: 50 }, null)).toBe('net');
    expect(leadingFigure({ expenseMinor: 100, incomeMinor: 0 }, null)).toBe('spent');
    expect(leadingFigure({ expenseMinor: 0, incomeMinor: 50 }, null)).toBe('received');
    expect(leadingFigure({ expenseMinor: 0, incomeMinor: 0 }, 'income')).toBe('received');
    expect(leadingFigure({ expenseMinor: 0, incomeMinor: 0 }, null)).toBe('spent');
  });

  it('keeps a hidden filter in view while it is on (D-280)', () => {
    const filters = read('features', 'transactions', 'transaction-filters.tsx');
    expect(filters).toContain('testID="transactions-filter-toggle"');
    expect(filters).toContain('accessibilityState={{ expanded }}');
    for (const shown of [
      'expanded || filter.source !== null',
      'expanded || selectedCategory !== null',
      'sphere !== null || (expanded && businessMode)',
      'walletId !== null || (expanded && wallets.length > 0)',
    ]) {
      expect(filters).toContain(shown);
    }
  });

  it('gives the Plan tiles equal columns, not widths grown from their text (D-281)', () => {
    const hub = read('features', 'loop', 'plan-hub.tsx');
    expect(hub).toMatch(/ tile: \{ flex: 1,/);
    expect(hub).not.toContain('flexBasis');
  });

  it('asks "Still using these?" once, with a spoken question on every button (D-281)', () => {
    const plan = read('features', 'habit', 'plan-screen.tsx');
    expect(plan).toContain('pendingSubscriptions.slice(0, SUBSCRIPTION_ROWS)');
    expect(plan).toContain('testID="plan-subs-more"');
    expect(plan.match(/accessibilityLabel=\{`\$\{question\} /g)).toHaveLength(2);
  });

  it('passes the alignment of an amount to its symbol, which iOS aligns the line by', () => {
    expect(read('components', 'money-text.tsx')).toContain("textAlign: flat?.textAlign ?? 'left'");
  });

  it('writes the day and month without a year, also across New Year', () => {
    expect(dayMonth('2027-01-08', 'en')).toBe('8 Jan');
    expect(dayMonth('2027-01-08', 'bn')).toBe('৮ জানুয়ারি');
  });

  it('has a wording for exactly one', () => {
    expect(en['transactions.items.one']).toBe('1 item');
    expect(en['occasion.card.title.one']).toContain('in 1 week');
    for (const dict of [en, bn]) {
      expect(dict['occasion.card.title.one']).not.toContain('{weeks}');
      expect(dict['occasion.fund.covers.one']).not.toContain('{weeks}');
    }
  });
});
