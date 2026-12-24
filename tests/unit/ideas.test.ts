import type { LocalDate } from '@/domain/date/local-date';
import { budgetIdeas, findIdeas, hiddenIdeas, ideaKey, kindIdeas, monthBack, paceIdeas, type IdeasInput, type ReceiptLineRow } from '@/domain/insights/ideas';
import type { CategoryFacts, ExpenseRow } from '@/domain/insights/spending-memory';
import { workingForIdea } from '@/domain/insights/working';

const TODAY = '2026-12-15' as LocalDate;

const categories = new Map<string, CategoryFacts>([
  ['cat_food', { id: 'cat_food', groupId: 'grp_food', spendClass: 'neutral' }],
  ['cat_eating_out', { id: 'cat_eating_out', groupId: 'grp_food', spendClass: 'neutral' }],
  ['cat_shopping', { id: 'cat_shopping', groupId: 'grp_lifestyle', spendClass: 'neutral' }],
  ['cat_household', { id: 'cat_household', groupId: 'grp_home', spendClass: 'neutral' }],
  ['cat_housing', { id: 'cat_housing', groupId: 'grp_home', spendClass: 'essential' }],
  ['cat_untracked', { id: 'cat_untracked', groupId: 'grp_other', spendClass: 'neutral' }],
]);

let counter = 0;
function row(date: string, amountMinor: number, categoryId: string): ExpenseRow {
  counter += 1;
  return { id: `t${counter}`, date: date as LocalDate, amountMinor, categoryId, merchantKey: null, merchant: null };
}

function line(entryId: string, entryDate: string, totalMinor: number, entryCategoryId: string, lineCategoryId: string, itemKind: ReceiptLineRow['itemKind'] = null): ReceiptLineRow {
  return { receiptId: `r-${entryId}`, entryId, entryDate: entryDate as LocalDate, entryCategoryId, lineCategoryId, itemKind, totalMinor };
}

function input(overrides: Partial<IdeasInput> = {}): IdeasInput {
  return {
    currency: 'BDT',
    today: TODAY,
    expenses: [],
    firstExpenseDate: '2026-08-01' as LocalDate,
    categories,
    limitedCategoryIds: new Set(),
    limitedGroupIds: new Set(),
    receiptLines: [],
    ...overrides,
  };
}

describe('ideas', () => {
  beforeEach(() => {
    counter = 0;
  });

  it('finds the month a number of months back, across a year end', () => {
    expect(monthBack(TODAY, 0)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthBack('2026-01-10' as LocalDate, 1)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(monthBack('2026-03-31' as LocalDate, 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('idea 1: a non-essential group ahead of its usual pace', () => {
    const expenses = [row('2026-09-05', 100_000, 'cat_food'), row('2026-10-05', 100_000, 'cat_food'), row('2026-11-05', 100_000, 'cat_eating_out'), row('2026-12-05', 200_000, 'cat_food')];
    const ideas = paceIdeas(input({ expenses }));
    expect(ideas).toEqual([expect.objectContaining({ type: 'pace', groupId: 'grp_food', currentMinor: 200_000, usualMinor: 100_000, monthsOfHistory: 3 })]);
    const working = workingForIdea(ideas[0]!, categories);
    expect(working).toMatchObject({ from: '2026-12-01', to: TODAY, categoryIds: ['cat_eating_out', 'cat_food'] });
  });

  it('idea 1: no pace idea for a group holding an essential, or with under two months', () => {
    const expenses = [row('2026-10-05', 100_000, 'cat_household'), row('2026-11-05', 100_000, 'cat_household'), row('2026-12-05', 300_000, 'cat_household')];
    expect(paceIdeas(input({ expenses }))).toEqual([]);
    const food = [row('2026-11-05', 100_000, 'cat_food'), row('2026-12-05', 300_000, 'cat_food')];
    expect(paceIdeas(input({ expenses: food, firstExpenseDate: '2026-11-01' as LocalDate }))).toEqual([]);
  });

  it('idea 2: a limit for a steady category without one, rounded up', () => {
    const expenses = [row('2026-09-05', 120_000, 'cat_shopping'), row('2026-10-05', 130_000, 'cat_shopping'), row('2026-11-05', 125_000, 'cat_shopping')];
    const ideas = budgetIdeas(input({ expenses }));
    expect(ideas).toEqual([expect.objectContaining({ type: 'budget', categoryId: 'cat_shopping', usualMinor: 125_000 })]);
    expect(ideas[0]?.type === 'budget' && ideas[0].suggestedMinor >= 125_000).toBe(true);
    expect(budgetIdeas(input({ expenses, limitedCategoryIds: new Set(['cat_shopping']) }))).toEqual([]);
    expect(budgetIdeas(input({ expenses, limitedGroupIds: new Set(['grp_lifestyle']) }))).toEqual([]);
  });

  it('idea 2: never for an essential, Untracked or a small usual', () => {
    const expenses = ['2026-09-05', '2026-10-05', '2026-11-05'].flatMap((date) => [row(date, 900_000, 'cat_housing'), row(date, 900_000, 'cat_untracked'), row(date, 50_000, 'cat_food')]);
    expect(budgetIdeas(input({ expenses }))).toEqual([]);
  });

  it('idea 3: other categories hiding inside one category, with the receipt to split', () => {
    const receiptLines = [
      line('e1', '2026-12-10', 40_000, 'cat_food', 'cat_household'),
      line('e1', '2026-12-10', 10_000, 'cat_food', 'cat_food'),
      line('e2', '2026-12-12', 15_000, 'cat_food', 'cat_shopping'),
      line('e3', '2026-10-01', 90_000, 'cat_food', 'cat_household'),
    ];
    const ideas = hiddenIdeas(input({ receiptLines }));
    expect(ideas).toEqual([
      expect.objectContaining({ type: 'hidden', categoryId: 'cat_food', insideMinor: 55_000, insideCategoryIds: ['cat_household', 'cat_shopping'], receiptId: 'r-e1', entryId: 'e1', entryIds: ['e2', 'e1'] }),
    ]);
    expect(workingForIdea(ideas[0]!, categories).transactionIds).toEqual(['e2', 'e1']);
    expect(hiddenIdeas(input({ receiptLines: receiptLines.slice(1) }))).toEqual([]);
  });

  it('idea 4: a treat kind growing, read from receipt lines only', () => {
    const receiptLines = [
      line('a', '2026-10-01', 20_000, 'cat_food', 'cat_food', 'snacks'),
      line('b', '2026-11-03', 20_000, 'cat_food', 'cat_food', 'snacks'),
      line('c', '2026-12-03', 60_000, 'cat_food', 'cat_food', 'snacks'),
      line('d', '2026-12-04', 90_000, 'cat_food', 'cat_food', 'rice_grains'),
    ];
    expect(kindIdeas(input({ receiptLines }))).toEqual([expect.objectContaining({ type: 'kind', kind: 'snacks', currentMinor: 60_000, usualMinor: 20_000, entryIds: ['c'] })]);
    expect(kindIdeas(input({ receiptLines: receiptLines.slice(1) }))).toEqual([]);
  });

  it('orders pace, hidden, kind, then budget, with one key per target', () => {
    const expenses = [row('2026-09-05', 120_000, 'cat_shopping'), row('2026-10-05', 130_000, 'cat_shopping'), row('2026-11-05', 125_000, 'cat_shopping'), row('2026-12-05', 400_000, 'cat_shopping')];
    const ideas = findIdeas(input({ expenses }));
    expect(ideas.map((idea) => idea.type)).toEqual(['pace', 'budget']);
    expect(ideas.map(ideaKey)).toEqual(['idea:pace:grp_lifestyle', 'idea:budget:cat_shopping']);
  });
});
