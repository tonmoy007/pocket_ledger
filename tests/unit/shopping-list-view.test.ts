import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ITEM_KINDS } from '@/domain/lines/item-kinds';
import { groupRows, listGroup } from '@/domain/shopping/list-groups';
import { splitItems } from '@/domain/shopping/parse-input';
import { tripSummary } from '@/features/shopping/shopping-text';

describe('several items in one go (D-259)', () => {
  it('splits at commas, semicolons and new lines, not inside a number', () => {
    expect(splitItems('eggs 12, milk, rice 5 kg')).toEqual(['eggs 12', 'milk', 'rice 5 kg']);
    expect(splitItems('ডিম ১২,দুধ;চাল ৫ কেজি\nলবণ')).toEqual(['ডিম ১২', 'দুধ', 'চাল ৫ কেজি', 'লবণ']);
    expect(splitItems('milk,7up')).toEqual(['milk', '7up']);
    expect(splitItems('sugar 1,000 g')).toEqual(['sugar 1,000 g']);
    expect(splitItems(' , eggs , ')).toEqual(['eggs']);
    expect(splitItems('  ')).toEqual([]);
  });
});

describe('the list by kind (D-259)', () => {
  it('knows a group for every kind and keeps the order of the rows', () => {
    for (const kind of ITEM_KINDS) expect(listGroup(kind)).toBeDefined();
    expect(listGroup(null)).toBe('other');
    expect(listGroup('something new')).toBe('other');
    const rows = ['cleaning', 'fish_meat', null, 'vegetables_fruit', 'eggs_dairy'];
    expect(groupRows(rows, (kind) => kind)).toEqual([
      { group: 'vegetables', rows: ['vegetables_fruit'] },
      { group: 'fishMeat', rows: ['fish_meat', 'eggs_dairy'] },
      { group: 'household', rows: ['cleaning'] },
      { group: 'other', rows: [null] },
    ]);
  });
});

describe('what a saved trip is called (D-260)', () => {
  const t = (_key: string, params?: Readonly<Record<string, string | number>>) => `${params?.names} and ${params?.n} more`;
  it('names up to four items, or three and the rest', () => {
    expect(tripSummary(['Rice'], t, 'en')).toBe('Rice');
    expect(tripSummary(['Rice', 'Eggs', 'Oil', 'Salt'], t, 'en')).toBe('Rice, Eggs, Oil, Salt');
    expect(tripSummary(['Rice', 'Eggs', 'Oil', 'Salt', 'Tea'], t, 'en')).toBe('Rice, Eggs, Oil and 2 more');
  });
  it('always fits the description of an entry', () => {
    const long = Array.from({ length: 30 }, (_, index) => `${index}`.padEnd(60, 'x'));
    expect(tripSummary(long, t, 'en').length).toBeLessThanOrEqual(200);
  });
});

it('shows the comparison on Home only when there is something to compare with (D-261)', () => {
  const source = readFileSync(join(__dirname, '../../src/features/dashboard/dashboard-screen.tsx'), 'utf8');
  expect(source).toMatch(/previous\.expenseMinor > 0 \? \(\s*<Reveal index=\{3\}>\s*<ComparisonCard/);
});
