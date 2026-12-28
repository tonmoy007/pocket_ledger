import { emptyItemDraft, evaluateForm, formFromParsed, readItemDraft, type ReviewForm } from '@/domain/receipt/review-form';
import type { ParsedReceipt } from '@/domain/receipt/types';

const TODAY = '2026-12-08';

const parsed: ParsedReceipt = {
  merchant: 'FRESHMART SUPER SHOP',
  receiptDate: '2026-12-05',
  items: [
    { name: 'Miniket Rice 5kg', quantity: 1, unitPriceMinor: 42000, totalMinor: 42000, needsReview: false },
    { name: 'Onion Local', quantity: 1.25, unitPriceMinor: 6000, totalMinor: 7500, needsReview: true },
  ],
  subtotalMinor: 49500,
  taxMinor: 2475,
  discountMinor: null,
  roundingMinor: -75,
  totalMinor: 51900,
  unreadRows: [],
  itemRows: [[0], [1]],
  kind: 'receipt',
  totalNeedsReview: false,
  unreadRowIndexes: [],
  otherScriptRows: 0,
};

function seed() {
  let next = 0;
  return { today: TODAY, categoryId: 'cat_groceries', newId: () => `id-${++next}` };
}

describe('formFromParsed', () => {
  it('fills every field as editable text', () => {
    expect(formFromParsed(parsed, seed())).toEqual({
      merchant: 'FRESHMART SUPER SHOP',
      date: '2026-12-05',
      categoryId: 'cat_groceries',
      items: [
        { id: 'id-1', name: 'Miniket Rice 5kg', quantity: '1', unitPrice: '420.00', total: '420.00', needsReview: false },
        { id: 'id-2', name: 'Onion Local', quantity: '1.25', unitPrice: '60.00', total: '75.00', needsReview: true },
      ],
      subtotal: '495.00',
      tax: '24.75',
      discount: '',
      rounding: '-0.75',
      total: '519.00',
    });
  });

  it('defaults a date that was not read to today and leaves unread numbers empty', () => {
    const form = formFromParsed({ ...parsed, merchant: null, receiptDate: null, totalMinor: null, items: [] }, seed());
    expect(form).toMatchObject({ merchant: '', date: TODAY, total: '', items: [] });
  });
});

describe('evaluateForm', () => {
  const form: ReviewForm = formFromParsed(parsed, seed());

  it('accepts a form whose numbers add up', () => {
    const result = evaluateForm(form, TODAY);
    expect(result.canSave).toBe(true);
    expect(result.reconcile.status).toBe('matched');
    expect(result).toMatchObject({ subtotalMinor: 49500, taxMinor: 2475, discountMinor: null, roundingMinor: -75, totalMinor: 51900 });
    expect(result.items).toHaveLength(2);
  });

  it('lets a mismatched receipt be saved, and reports the mismatch', () => {
    const result = evaluateForm({ ...form, total: '600' }, TODAY);
    expect(result.reconcile.status).toBe('mismatch');
    expect(result.canSave).toBe(true);
    expect(result.totalMinor).toBe(60000);
  });

  it.each([
    ['an empty total', { total: '' }, 'total'],
    ['a zero total', { total: '0' }, 'total'],
    ['a total that is not a number', { total: '12O.00' }, 'total'],
    ['a negative tax', { tax: '-5' }, 'tax'],
    ['a discount that is not a number', { discount: 'ten' }, 'discount'],
    ['a rounding that is not a number', { rounding: '0.255' }, 'rounding'],
    ['an impossible date', { date: '2026-02-30' }, 'date'],
    ['a date after today', { date: '2026-12-09' }, 'date'],
    ['no category', { categoryId: null }, 'category'],
  ])('blocks saving with %s', (_label, change, field) => {
    const result = evaluateForm({ ...form, ...change }, TODAY);
    expect(result.canSave).toBe(false);
    expect([...result.errors]).toContain(field);
  });

  it('blocks saving while a line is incomplete, and leaves it out of the sum', () => {
    const result = evaluateForm({ ...form, items: [...form.items, emptyItemDraft('new')] }, TODAY);
    expect(result.canSave).toBe(false);
    expect([...result.invalidItemIds]).toEqual(['new']);
    expect(result.reconcile.itemsSumMinor).toBe(49500);
  });

  it('accepts Bengali digits and grouping in typed amounts', () => {
    const result = evaluateForm({ ...form, subtotal: '৪৯৫', tax: '', rounding: '', total: '৪৯৫.০০' }, TODAY);
    expect(result).toMatchObject({ subtotalMinor: 49500, totalMinor: 49500, canSave: true });
  });

  it('is incomplete without a total and never fills one in', () => {
    const result = evaluateForm({ ...form, total: '' }, TODAY);
    expect(result.totalMinor).toBeNull();
    expect(result.reconcile.status).toBe('incomplete');
  });
});

describe('readItemDraft', () => {
  const draft = { id: 'x', name: ' Milk 1L ', quantity: '2', unitPrice: '95', total: '190.00', needsReview: false };

  it('reads a complete line', () => {
    expect(readItemDraft(draft)).toEqual({ id: 'x', name: 'Milk 1L', quantity: 2, unitPriceMinor: 9500, totalMinor: 19000 });
  });

  it('keeps the discount printed on a line until its total is changed (D-300)', () => {
    const [line] = formFromParsed({ ...parsed, items: [{ name: 'Milk Powder', quantity: 1, unitPriceMinor: 79000, totalMinor: 79000, discountMinor: 5000, needsReview: false }] }, seed()).items;
    if (line === undefined) throw new Error('expected a line');
    expect(readItemDraft({ ...line, name: 'Milk' })).toMatchObject({ totalMinor: 79000, discountMinor: 5000 });
    expect(readItemDraft({ ...line, total: '740' })?.discountMinor).toBeUndefined();
  });

  it('keeps optional columns empty and allows a negative line total', () => {
    expect(readItemDraft({ ...draft, name: 'Item Discount', quantity: '', unitPrice: '', total: '-35' })).toEqual({
      id: 'x',
      name: 'Item Discount',
      quantity: null,
      unitPriceMinor: null,
      totalMinor: -3500,
    });
  });

  it.each([
    { name: '' },
    { total: '' },
    { total: 'abc' },
    { quantity: '0' },
    { quantity: '-1' },
    { quantity: '1.23456' },
    { unitPrice: '-5' },
    { unitPrice: '9.999' },
  ])('rejects %p', (change) => {
    expect(readItemDraft({ ...draft, ...change })).toBeNull();
  });
});
