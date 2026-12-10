import type { Category } from '@/domain/category/category';
import { DEFAULT_CATEGORIES, UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import {
  addToAmount,
  amountInputText,
  categoriesFor,
  emptyEntryForm,
  evaluateEntry,
  isEntryDirty,
  manualEntryInputSchema,
  suggestedCategory,
  toManualEntryInput,
  withType,
  type EntryForm,
} from '@/domain/transaction/manual-entry';

const TODAY = '2026-12-08';
const CATEGORIES: Category[] = DEFAULT_CATEGORIES.filter((category) => category.id !== UNTRACKED_CATEGORY_ID).map((category) => ({ ...category, isDefault: true, pinned: false }));

const form = (overrides: Partial<EntryForm> = {}): EntryForm => ({
  ...emptyEntryForm(TODAY),
  amount: '250',
  categoryId: 'cat_food',
  ...overrides,
});

describe('manual entry form', () => {
  it('starts as an empty expense dated today', () => {
    expect(emptyEntryForm(TODAY)).toEqual({
      type: 'expense',
      amount: '',
      categoryId: null,
      date: TODAY,
      merchant: '',
      description: '',
      notes: '',
    });
  });

  it.each([
    ['250', 25000],
    ['1,200.50', 120050],
    ['৳ 1200.5', 120050],
    ['১২০০', 120000],
    ['0.01', 1],
    ['999999999.99', 99_999_999_999],
  ])('reads the amount %p as %p poisha', (amount, minor) => {
    const evaluation = evaluateEntry(form({ amount }), TODAY);
    expect(evaluation.amountMinor).toBe(minor);
    expect(evaluation.canSave).toBe(true);
  });

  it('requires an amount', () => {
    const evaluation = evaluateEntry(form({ amount: '   ' }), TODAY);
    expect(evaluation.errors.get('amount')).toBe('required');
    expect(evaluation.canSave).toBe(false);
  });

  it.each(['0', '0.00', '-50', '12.345', 'abc', '1000000000000', '1.2.3'])('rejects the amount %p', (amount) => {
    const evaluation = evaluateEntry(form({ amount }), TODAY);
    expect(evaluation.errors.get('amount')).toBe('invalid');
    expect(evaluation.amountMinor).toBeNull();
    expect(evaluation.canSave).toBe(false);
  });

  it('requires a category and a calendar date', () => {
    const evaluation = evaluateEntry(form({ categoryId: null, date: '2026-02-30' }), TODAY);
    expect(evaluation.errors.get('category')).toBe('required');
    expect(evaluation.errors.get('date')).toBe('invalid');
  });

  it('allows a future date but points it out', () => {
    const future = evaluateEntry(form({ date: '2026-12-09' }), TODAY);
    expect(future).toMatchObject({ futureDate: true, canSave: true });
    expect(evaluateEntry(form({ date: TODAY }), TODAY).futureDate).toBe(false);
    expect(evaluateEntry(form({ date: 'soon' }), TODAY).futureDate).toBe(false);
  });

  it('offers only the categories that fit the type, and suggests one', () => {
    expect(categoriesFor('income', CATEGORIES).map((category) => category.id)).toEqual(['cat_salary', 'cat_freelance', 'cat_other']);
    expect(categoriesFor('expense', CATEGORIES)).toHaveLength(14);
    expect(suggestedCategory('expense', CATEGORIES)).toBe('cat_food');
    expect(suggestedCategory('income', CATEGORIES)).toBe('cat_salary');
    expect(suggestedCategory('income', CATEGORIES.filter((category) => category.id !== 'cat_salary'))).toBe('cat_freelance');
    expect(suggestedCategory('income', [])).toBeNull();
  });

  it('keeps a category that fits the new type and replaces one that does not', () => {
    expect(withType(form({ categoryId: 'cat_groceries' }), 'income', CATEGORIES)).toMatchObject({ type: 'income', categoryId: 'cat_salary' });
    expect(withType(form({ categoryId: 'cat_other' }), 'income', CATEGORIES)).toMatchObject({ type: 'income', categoryId: 'cat_other' });
    const typed = form({ amount: '75', merchant: 'Tea stall' });
    expect(withType(typed, 'income', CATEGORIES)).toMatchObject({ amount: '75', merchant: 'Tea stall' });
  });

  it('adds quick amounts in whole poisha', () => {
    expect(addToAmount('', 10_000)).toBe('100');
    expect(addToAmount('1,250.50', 5_000)).toBe('1300.50');
    expect(addToAmount('৳১০০', 10_000)).toBe('200');
    expect(addToAmount('0.10', 5_000)).toBe('50.10');
    expect(addToAmount('abc', 50_000)).toBe('500');
    expect(addToAmount('-20', 5_000)).toBe('50');
    expect(addToAmount('999999999.99', 100_000)).toBe('999999999.99');
  });

  it('writes amounts for the input without grouping or a needless fraction', () => {
    expect(amountInputText(120_000)).toBe('1200');
    expect(amountInputText(120_050)).toBe('1200.50');
    expect(amountInputText(5)).toBe('0.05');
  });

  it('knows when something was typed', () => {
    expect(isEntryDirty(emptyEntryForm(TODAY))).toBe(false);
    expect(isEntryDirty({ ...emptyEntryForm(TODAY), notes: '  ' })).toBe(false);
    expect(isEntryDirty({ ...emptyEntryForm(TODAY), merchant: 'x' })).toBe(true);
  });

  it('builds the service input with trimmed text and nulls for empty fields', () => {
    const entry = form({ amount: '1,200.50', merchant: '  Tea stall ', description: ' ', notes: 'with friends' });
    const input = toManualEntryInput(entry, evaluateEntry(entry, TODAY), 'tx-1');
    expect(input).toEqual({
      id: 'tx-1',
      type: 'expense',
      amountMinor: 120050,
      categoryId: 'cat_food',
      transactionDate: TODAY,
      merchant: 'Tea stall',
      description: null,
      notes: 'with friends',
    });
    expect(manualEntryInputSchema.safeParse(input).success).toBe(true);
  });

  it('builds nothing for a form that cannot be saved', () => {
    const entry = form({ amount: '' });
    expect(toManualEntryInput(entry, evaluateEntry(entry, TODAY), 'tx-1')).toBeNull();
  });
});

describe('manual entry input schema', () => {
  const valid = {
    id: 'tx-1',
    type: 'income',
    amountMinor: 5_000_000,
    categoryId: 'cat_salary',
    transactionDate: TODAY,
    merchant: null,
    description: 'December salary',
    notes: null,
  };

  it('accepts a valid entry', () => {
    expect(manualEntryInputSchema.parse(valid)).toEqual(valid);
  });

  it.each([
    ['a zero amount', { amountMinor: 0 }, 'amountMinor'],
    ['a fractional amount', { amountMinor: 10.5 }, 'amountMinor'],
    ['an amount over the limit', { amountMinor: 100_000_000_000 }, 'amountMinor'],
    ['an unknown type', { type: 'transfer' }, 'type'],
    ['a date that does not exist', { transactionDate: '2026-02-29' }, 'transactionDate'],
    ['a missing category', { categoryId: '' }, 'categoryId'],
    ['a merchant that is too long', { merchant: 'x'.repeat(121) }, 'merchant'],
  ])('rejects %s', (_, patch, field) => {
    const result = manualEntryInputSchema.safeParse({ ...valid, ...patch });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain(field);
  });

  it('rejects fields it does not know, such as a source or a receipt', () => {
    expect(manualEntryInputSchema.safeParse({ ...valid, source: 'receipt' }).success).toBe(false);
  });
});
