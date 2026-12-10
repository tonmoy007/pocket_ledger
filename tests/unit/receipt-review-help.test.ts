import { evaluateForm, type ItemDraft, type ReviewForm } from '@/domain/receipt/review-form';
import { dateOptions, itemsNeedingAttention, readyToSave, suggestFixes } from '@/domain/receipt/review-help';

const TODAY = '2026-12-08';

const item = (id: string, name: string, total: string, extra: Partial<ItemDraft> = {}): ItemDraft => ({
  id,
  name,
  quantity: '',
  unitPrice: '',
  total,
  needsReview: false,
  ...extra,
});

function form(items: ItemDraft[], patch: Partial<ReviewForm> = {}): ReviewForm {
  return {
    merchant: 'FRESHMART',
    date: '2026-12-05',
    categoryId: 'cat_groceries',
    items,
    subtotal: '',
    tax: '',
    discount: '',
    rounding: '',
    total: '',
    ...patch,
  };
}

describe('lines that need a look', () => {
  it('lists marked lines and lines missing a name or amount', () => {
    const value = form([item('a', 'Rice', '420.00'), item('b', 'Dal', '120.00', { needsReview: true }), item('c', '', '5.00')], {
      total: '545.00',
    });
    expect(itemsNeedingAttention(value, evaluateForm(value, TODAY)).map((entry) => entry.id)).toEqual(['b', 'c']);
  });
});

describe('ready to save as read', () => {
  const clean = form([item('a', 'Rice', '420.00'), item('b', 'Dal', '120.00')], { subtotal: '540.00', total: '540.00' });

  it('is ready when everything adds up and was read', () => {
    expect(readyToSave(clean, evaluateForm(clean, TODAY), { dateWasRead: true })).toEqual({ ready: true, attention: 0 });
  });

  it.each([
    ['the date was not read', clean, false],
    ['a line needs a look', form([item('a', 'Rice', '420.00', { needsReview: true }), item('b', 'Dal', '120.00')], { subtotal: '540.00', total: '540.00' }), true],
    ['the shop is empty', { ...clean, merchant: ' ' }, true],
    ['the numbers do not add up', { ...clean, total: '600.00' }, true],
    ['there is no total', { ...clean, total: '' }, true],
  ])('is not ready when %s', (_, value, dateWasRead) => {
    expect(readyToSave(value, evaluateForm(value, TODAY), { dateWasRead }).ready).toBe(false);
  });
});

describe('one-tap fixes for a mismatch', () => {
  it('offers to remove a line printed twice, repeated lines first', () => {
    const value = form(
      [item('a', 'Milk 1L', '95.00'), item('b', 'Rice', '420.00'), item('c', 'Rice', '420.00'), item('d', 'Eggs', '420.00')],
      { subtotal: '935.00', total: '935.00' },
    );
    const fixes = suggestFixes(evaluateForm(value, TODAY));
    expect(fixes[0]).toEqual({ kind: 'remove_line', itemId: 'c', amountMinor: 42000, repeated: true });
    expect(fixes.map((fix) => fix.kind)).toEqual(['remove_line', 'remove_line', 'remove_line']);
  });

  it('offers quantity × price for a misread line total', () => {
    const value = form([item('a', 'Tissue', '720.09', { quantity: '1', unitPrice: '720.00' }), item('b', 'Rice', '420.00')], {
      subtotal: '1140.00',
      total: '1140.00',
    });
    // 9 poisha is within the tolerance, so this already matches; make the misread bigger.
    expect(suggestFixes(evaluateForm(value, TODAY))).toEqual([]);
    const misread = { ...value, items: [item('a', 'Tissue', '729.00', { quantity: '1', unitPrice: '720.00' }), item('b', 'Rice', '420.00')] };
    expect(suggestFixes(evaluateForm(misread, TODAY))).toEqual([{ kind: 'use_product', itemId: 'a', fromMinor: 72900, toMinor: 72000 }]);
  });

  it('offers to add the missing amount as a line', () => {
    const value = form([item('a', 'Rice', '420.00')], { subtotal: '540.00', total: '540.00' });
    expect(suggestFixes(evaluateForm(value, TODAY))).toEqual([{ kind: 'add_line', amountMinor: 12000 }]);
  });

  it('offers nothing without a subtotal, or when the items match', () => {
    const noSubtotal = form([item('a', 'Rice', '420.00')], { total: '540.00' });
    expect(suggestFixes(evaluateForm(noSubtotal, TODAY))).toEqual([]);
    const matched = form([item('a', 'Rice', '420.00')], { subtotal: '420.00', total: '420.00' });
    expect(suggestFixes(evaluateForm(matched, TODAY))).toEqual([]);
  });

  it('never changes the form by itself', () => {
    const value = form([item('a', 'Rice', '420.00'), item('b', 'Rice', '420.00')], { subtotal: '420.00', total: '420.00' });
    const before = JSON.stringify(value);
    suggestFixes(evaluateForm(value, TODAY));
    expect(JSON.stringify(value)).toBe(before);
  });
});

describe('date chips', () => {
  it('offers the receipt date, today and yesterday without repeats', () => {
    expect(dateOptions('2026-12-05', TODAY).map((option) => option.kind)).toEqual(['receipt', 'today', 'yesterday']);
    expect(dateOptions('2026-12-07', TODAY).map((option) => option.kind)).toEqual(['today', 'yesterday']);
    expect(dateOptions(null, TODAY)).toEqual([
      { date: '2026-12-08', kind: 'today' },
      { date: '2026-12-07', kind: 'yesterday' },
    ]);
  });
});
