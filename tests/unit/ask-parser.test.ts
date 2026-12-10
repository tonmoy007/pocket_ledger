import { findShop, hasPhrase, normalizeQuestion, parseQuestion, resolveDates, type AskContext } from '@/domain/ask/ask-parser';
import { askSpecSchema } from '@/domain/ask/ask-spec';

// Tuesday 15 December 2026; weeks start on Saturday (6).
const context: AskContext = {
  today: '2026-12-15',
  weekStart: 6,
  categories: [
    { id: 'cat_food', names: ['Food', 'খাবার'] },
    { id: 'cat_groceries', names: ['Groceries', 'বাজার'] },
    { id: 'cat_transportation', names: ['Transport', 'যাতায়াত'] },
    { id: 'cat_shopping', names: ['Shopping', 'কেনাকাটা'] },
    { id: 'custom_tuition', names: ['Tuition fee'] },
  ],
};

const parse = (question: string) => parseQuestion(question, context);

describe('Ask Your Money parser', () => {
  it('normalizes Bengali digits, case and punctuation', () => {
    expect(normalizeQuestion('  গত ৭ দিনে  কত খরচ?! ')).toBe('গত 7 দিনে কত খরচ');
    expect(normalizeQuestion('How much did I SPEND, at Agora?')).toBe('how much did i spend at agora');
  });

  it('matches phrases at word starts, with Bangla endings and Banglish suffixes', () => {
    expect(hasPhrase('গত মাসে খাবারে কত', 'গত মাস')).toBe(true);
    expect(hasPhrase('khabare koto', 'khabar')).toBe(true);
    expect(hasPhrase('catering', 'cat')).toBe(false);
    expect(hasPhrase('ajker', 'aj')).toBe(false);
  });

  it.each([
    ['How much did I spend on food last month?', { intent: 'category_spending', categoryId: 'cat_food', range: { from: '2026-11-01', to: '2026-11-30' } }],
    ['গত মাসে খাবারে কত খরচ হয়েছে', { intent: 'category_spending', categoryId: 'cat_food', range: { from: '2026-11-01', to: '2026-11-30' } }],
    ['goto mashe khabar e koto khoroch', { intent: 'category_spending', categoryId: 'cat_food', range: { from: '2026-11-01', to: '2026-11-30' } }],
    ['How much did I spend on groceries this week?', { intent: 'category_spending', categoryId: 'cat_groceries', range: { from: '2026-12-12', to: '2026-12-15' } }],
    ['tuition fee this year', { intent: 'category_spending', categoryId: 'custom_tuition', range: { from: '2026-01-01', to: '2026-12-15' } }],
    ['rickshaw vara koto gelo ei shoptah', { intent: 'category_spending', categoryId: 'cat_transportation' }],
    ['How much money did I receive this month?', { intent: 'total_income', range: { from: '2026-12-01', to: '2026-12-15' } }],
    ['এই মাসে কত আয় হয়েছে', { intent: 'total_income' }],
    ['Show my five largest expenses', { intent: 'largest_expenses', top: 5 }],
    ['top 3 expenses last month', { intent: 'largest_expenses', top: 3, range: { from: '2026-11-01', to: '2026-11-30' } }],
    ['সবচেয়ে বড় ১০টি খরচ', { intent: 'largest_expenses', top: 10 }],
    ['biggest 50 expenses', { intent: 'largest_expenses', top: 10 }],
    ["Compare this month's spending with last month", { intent: 'compare_periods' }],
    ['এই মাসের খরচ গত মাসের সাথে তুলনা', { intent: 'compare_periods' }],
    ['Which category increased the most?', { intent: 'top_category_increase' }],
    ['kon category te beshi bereche', { intent: 'top_category_increase' }],
    ['How much did I spend at Agora?', { intent: 'merchant_spending', merchantKey: 'agora' }],
    ['How much did I spend at Shwapno Gulshan last week', { intent: 'merchant_spending', merchantKey: 'shwapno gulshan', range: { from: '2026-12-05', to: '2026-12-11' } }],
    ['agora theke koto kinechi', { intent: 'merchant_spending', merchantKey: 'agora' }],
    ['আগোরা থেকে কত খরচ', { intent: 'merchant_spending', merchantKey: 'আগোরা' }],
    ['How much did I spend yesterday', { intent: 'total_spending', range: { from: '2026-12-14', to: '2026-12-14' } }],
    ['আজ কত খরচ', { intent: 'total_spending', range: { from: '2026-12-15', to: '2026-12-15' } }],
    ['spending in the last 30 days', { intent: 'total_spending', range: { from: '2026-11-16', to: '2026-12-15' } }],
    ['How much did I spend in March', { intent: 'total_spending', range: { from: '2026-03-01', to: '2026-03-31' } }],
  ])('reads "%s"', (question, expected) => {
    const result = parse(question);
    expect(result.status).toBe('success');
    if (result.status === 'success') {
      expect(result.spec).toMatchObject(expected);
      expect(askSpecSchema.safeParse(result.spec).success).toBe(true);
    }
  });

  it('assumes this month when no date is named, and says so', () => {
    const result = parse('How much did I spend on food?');
    expect(result).toMatchObject({ status: 'success', assumedRange: true, spec: { range: { from: '2026-12-01', to: '2026-12-15' } } });
    expect(parse('food last month')).toMatchObject({ assumedRange: false });
  });

  it('compares a running month with the same days of the month before, like Reports', () => {
    expect(parse('compare this month with last month')).toMatchObject({
      spec: { range: { from: '2026-12-01', to: '2026-12-15' }, previous: { from: '2026-11-01', to: '2026-11-15' } },
    });
  });

  it('asks which category when two are named', () => {
    expect(parse('food and shopping this month')).toEqual({
      status: 'needs_clarification',
      reason: 'which_category',
      categoryIds: ['cat_food', 'cat_shopping'],
      range: { from: '2026-12-01', to: '2026-12-15' },
      assumedRange: false,
    });
  });

  it.each(['', '   ', 'hello', 'what is the weather', 'DROP TABLE transactions; --', 'x'.repeat(201)])('does not guess at "%s"', (question) => {
    expect(parse(question)).toEqual({ status: 'unsupported' });
  });

  it('resolves a month later in the year to last year, and January to the December before', () => {
    expect(resolveDates('november', '2026-03-10', 0)?.range).toEqual({ from: '2025-11-01', to: '2025-11-30' });
    expect(resolveDates('january', '2026-03-10', 0)?.previous).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(resolveDates('hello', '2026-03-10', 0)).toBeNull();
  });

  it('reads a shop name without the date words after it', () => {
    expect(findShop('spent at agora this month')).toBe('agora');
    expect(findShop('how much did i spend')).toBeNull();
  });
});
