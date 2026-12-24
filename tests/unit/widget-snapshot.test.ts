import { redirectSystemPath } from '../../app/+native-intent';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import type { QuickAddOffer } from '@/domain/quick-add/quick-add';
import { incomeBar } from '@/domain/widgets/income-bar';
import { parseQuickAddLink } from '@/domain/widgets/widget-link';
import { translate } from '@/localization/i18n';
import { buildWidgetSnapshot, type WidgetDayFigures } from '@/services/widget-snapshot';
import { useCaptureStore } from '@/stores/capture-store';

const DAY: WidgetDayFigures = { date: '2026-12-23', spentMinor: 124_000, count: 3, monthExpenseMinor: 1_845_000, monthIncomeMinor: 4_500_000 };

function offer(id: string, name: string): QuickAddOffer {
  const category = DEFAULT_CATEGORIES.find((entry) => entry.id === 'cat_transportation');
  if (category === undefined) throw new Error('No category');
  return {
    item: { id, name, type: 'expense', categoryId: category.id, defaultAmountMinor: 777_700, description: 'secret note', notes: null },
    category: { ...category, isDefault: true, pinned: false },
  };
}

const build = (overrides: Partial<Parameters<typeof buildWidgetSnapshot>[0]> & { language?: 'en' | 'bn'; symbol?: string } = {}) => {
  const { language = 'en', symbol = '৳', ...rest } = overrides;
  return buildWidgetSnapshot({ days: [DAY], offers: [], showAmounts: false, moneyFormat: { language, symbol, currency: 'BDT' }, t: (key, params) => translate(language, key, params), ...rest });
};

describe('income bar (D-200)', () => {
  it.each([
    [0, 0, 'success'],
    [6_900, 69, 'success'],
    [7_000, 70, 'warning'],
    [8_900, 89, 'warning'],
    [9_000, 90, 'danger'],
    [10_000, 100, 'danger'],
  ])('%i of 10,000 poisha is %i%% and %s', (expense, percent, tone) => {
    expect(incomeBar(expense, 10_000)).toEqual({ percent, fill: percent, tone });
  });

  it('stays full and red past the income, and says how far past', () => {
    expect(incomeBar(15_000, 10_000)).toEqual({ percent: 150, fill: 100, tone: 'danger' });
    expect(incomeBar(10_000_000, 1)).toEqual({ percent: 999, fill: 100, tone: 'danger' });
  });

  it('is empty, not full, while no income is recorded', () => {
    expect(incomeBar(5_000, 0)).toEqual({ percent: null, fill: 0, tone: 'empty' });
  });
});

describe('widget text', () => {
  it('holds no amount anywhere while amounts are hidden', () => {
    const snapshot = build({ offers: [offer('a', 'Rickshaw')] });
    expect(snapshot.days[0]).toMatchObject({ amount: '৳••••', line: '3 entries today', share: '41% of this month’s income', fill: 41, tone: 'success' });
    const json = JSON.stringify(snapshot);
    for (const leak of ['1,240', '124000', '18,450', '1845000', '45,000', '4500000', '7,777', '777700', 'secret note']) expect(json).not.toContain(leak);
  });

  it('shows today and the month once amounts are on', () => {
    expect(build({ showAmounts: true }).days[0]).toMatchObject({
      amount: '৳1,240',
      line: 'This month ৳18,450',
      spoken: 'Spent today, ৳1,240. This month ৳18,450. 41% of this month’s income.',
    });
  });

  it('is in Bangla with Bengali digits', () => {
    const [day] = build({ showAmounts: true, language: 'bn' }).days;
    expect(day).toMatchObject({ amount: '৳১,২৪০', share: 'এই মাসের আয়ের ৪১%' });
    expect(JSON.stringify(day)).not.toMatch(/"(?:amount|line|share|spoken)":"[^"]*[0-9]/);
  });

  it('uses the chosen currency symbol, also while amounts are hidden (D-204)', () => {
    expect(build({ symbol: 'Tk' })).toMatchObject({ symbol: 'Tk', days: [{ amount: 'Tk\u00a0••••' }] });
    expect(build({ symbol: 'Tk', showAmounts: true }).days[0]).toMatchObject({ amount: 'Tk\u00a01,240', line: 'This month Tk\u00a018,450' });
  });

  it('counts entries in words that fit', () => {
    const line = (count: number) => build({ days: [{ ...DAY, count }] }).days[0]?.line;
    expect([line(0), line(1), line(2)]).toEqual(['No entries today', '1 entry today', '2 entries today']);
  });

  it('keeps the bar and says so when there is no income', () => {
    expect(build({ days: [{ ...DAY, monthIncomeMinor: 0 }] }).days[0]).toMatchObject({ share: 'No income this month', shareShort: 'No income this month', fill: 0, tone: 'empty' });
  });

  it('offers the first three saved items, by name and icon only', () => {
    const snapshot = build({ offers: ['a', 'b', 'c', 'd'].map((id) => offer(id, id.toUpperCase())) });
    expect(snapshot.items.map((item) => item.name)).toEqual(['A', 'B', 'C']);
    expect(Object.keys(snapshot.items[0] ?? {}).sort()).toEqual(['icon', 'id', 'name', 'type']);
  });
});

describe('quick add links (D-201)', () => {
  beforeEach(() => useCaptureStore.getState().close());

  it('reads the type and a saved item, and nothing else', () => {
    expect(parseQuickAddLink('pocketledger://quick-add?type=income')).toEqual({ type: 'income' });
    expect(parseQuickAddLink('pocketledger://quick-add?type=expense&item=a1-b2&amount=500')).toEqual({ type: 'expense', presetId: 'a1-b2' });
    expect(parseQuickAddLink('/quick-add')).toEqual({ type: 'expense' });
    expect(parseQuickAddLink("pocketledger://quick-add?type=drop&item=a'b")).toEqual({ type: 'expense' });
    for (const other of ['pocketledger://receipt/capture', 'pocketledger://settings/quick-add', 'pocketledger://quick-added', '/']) expect(parseQuickAddLink(other)).toBeNull();
  });

  it('opens the sheet over the current screen when the app is running, and over Home when it was closed', () => {
    expect(redirectSystemPath({ path: 'pocketledger://quick-add?type=income', initial: false })).toBeNull();
    expect(useCaptureStore.getState().view).toEqual({ kind: 'quick-add', type: 'income' });
    expect(redirectSystemPath({ path: 'pocketledger://quick-add?type=expense&item=a', initial: true })).toBe('/');
    expect(useCaptureStore.getState().view).toEqual({ kind: 'quick-add', type: 'expense', presetId: 'a' });
  });

  it('leaves every other link alone', () => {
    expect(redirectSystemPath({ path: 'pocketledger://receipt/capture', initial: true })).toBe('pocketledger://receipt/capture');
    expect(useCaptureStore.getState().view).toEqual({ kind: 'closed' });
  });
});
