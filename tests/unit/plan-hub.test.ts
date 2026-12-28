import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/** P8.2 (docs/product-evolution-plan.md), as far as source and strings can show. */
describe('Plan hub groups (P8.2)', () => {
  const root = join(__dirname, '..', '..');
  const plan = readFileSync(join(root, 'src', 'features', 'habit', 'plan-screen.tsx'), 'utf8');
  const hub = readFileSync(join(root, 'src', 'features', 'loop', 'plan-hub.tsx'), 'utf8');

  it('orders the four groups: savings goals, salary allocation, shopping plan, commitments', () => {
    const order = ['plan.group.savings', 'plan.group.salary', 'plan.group.shopping', 'plan.group.commitments', 'hub.title'].map((key) =>
      plan.indexOf(`t('${key}')`),
    );
    expect(order.every((index) => index > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('puts the shopping list and the 48-hour list under shopping and Baki Khata under commitments', () => {
    const shopping = plan.slice(plan.indexOf("t('plan.group.shopping')"), plan.indexOf("t('plan.group.commitments')"));
    const commitments = plan.slice(plan.indexOf("t('plan.group.commitments')"), plan.indexOf("t('hub.title')"));
    expect(shopping).toContain("<PlanHub only={['shopping', 'items', 'wishes']} />");
    expect(commitments).toContain("<PlanHub only={['baki']} />");
    expect(plan).toContain("<PlanHub only={['occasions', 'rule', 'story', 'how']} />");
  });

  it('shows the next bills and the way to all of them, before shopping (D-247)', () => {
    expect(plan.indexOf('<PlanBills')).toBeGreaterThan(plan.indexOf("t('plan.group.salary')"));
    expect(plan.indexOf('<PlanBills')).toBeLessThan(plan.indexOf("t('plan.group.shopping')"));
    const bills = readFileSync(join(root, 'src', 'features', 'bills', 'plan-bills.tsx'), 'utf8');
    expect(bills).toContain("router.push('/bills')");
    expect(bills).toContain("t('plan.bills.empty')");
  });

  it('keeps the split and the Pocket Check day in salary allocation', () => {
    const salary = plan.slice(plan.indexOf("t('plan.group.salary')"), plan.indexOf("t('plan.group.shopping')"));
    expect(salary).toContain('testID="plan-split-again"');
    expect(salary).toContain('testID="plan-pocket-now"');
    expect(salary).toContain('plan-pocket-day-');
  });

  it('keeps lent money, subscriptions and the family pot suggestion in commitments', () => {
    const commitments = plan.slice(plan.indexOf("t('plan.group.commitments')"), plan.indexOf("t('hub.title')"));
    expect(commitments).toContain("t('plan.lent.title')");
    expect(commitments).toContain('testID="plan-subs"');
    expect(commitments).toContain('testID="plan-family-suggest"');
  });

  it('never repeats a tool tile, and lets PlanHub narrow its links', () => {
    expect(hub).toContain('only?: readonly string[]');
    const ids = [...plan.matchAll(/<PlanHub only=\{\[([^\]]*)\]\} \/>/g)].flatMap((match) =>
      [...(match[1] ?? '').matchAll(/'([a-z]+)'/g)].map((item) => item[1]),
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids)).toEqual(new Set(['shopping', 'items', 'wishes', 'baki', 'occasions', 'rule', 'story', 'how']));
  });

  it('names the groups in both languages', () => {
    const keys = ['plan.group.savings', 'plan.group.salary', 'plan.group.shopping', 'plan.group.commitments'] as const;
    for (const key of keys) {
      expect(en[key].length).toBeGreaterThan(3);
      expect(bn[key].length).toBeGreaterThan(3);
    }
  });
});
