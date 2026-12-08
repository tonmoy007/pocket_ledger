import { DEFAULT_TOLERANCE_MINOR, reconcileReceipt, type ReconcileInput } from '@/domain/receipt/reconcile';

const base: ReconcileInput = {
  itemTotalsMinor: [42000, 19000, 13500],
  subtotalMinor: 74500,
  taxMinor: null,
  discountMinor: null,
  roundingMinor: null,
  totalMinor: 74500,
};

describe('reconcileReceipt', () => {
  it('matches a simple receipt', () => {
    const result = reconcileReceipt(base);
    expect(result).toMatchObject({
      status: 'matched',
      itemsSumMinor: 74500,
      items: { status: 'matched', differenceMinor: 0 },
      total: { status: 'matched', rule: 'tax_added', base: 'subtotal', expectedMinor: 74500, differenceMinor: 0 },
    });
  });

  it('accepts tax added on top of the subtotal', () => {
    const result = reconcileReceipt({ ...base, taxMinor: 3725, discountMinor: 5000, totalMinor: 73225 });
    expect(result.status).toBe('matched');
    expect(result.total.rule).toBe('tax_added');
  });

  it('accepts tax that is already included in the prices', () => {
    const result = reconcileReceipt({ ...base, taxMinor: 3548, discountMinor: 5000, totalMinor: 69500 });
    expect(result.status).toBe('matched');
    expect(result.total).toMatchObject({ rule: 'tax_included', expectedMinor: 69500 });
  });

  it('applies a printed rounding line with its sign', () => {
    const result = reconcileReceipt({ ...base, taxMinor: 3725, roundingMinor: -25, totalMinor: 78200 });
    expect(result.total).toMatchObject({ status: 'matched', expectedMinor: 78200, differenceMinor: 0 });
  });

  it('uses the sum of the items when no subtotal is printed', () => {
    const result = reconcileReceipt({ ...base, subtotalMinor: null, discountMinor: 4500, totalMinor: 70000 });
    expect(result.items.status).toBe('not_checked');
    expect(result.total).toMatchObject({ status: 'matched', base: 'items_sum' });
  });

  it('flags a missing line: items add up to less than the subtotal', () => {
    const result = reconcileReceipt({ ...base, itemTotalsMinor: [42000, 19000] });
    expect(result.status).toBe('mismatch');
    expect(result.items).toEqual({ status: 'mismatch', differenceMinor: -13500 });
    expect(result.total.status).toBe('matched');
  });

  it('flags a doubled line: items add up to more than the subtotal', () => {
    const result = reconcileReceipt({ ...base, itemTotalsMinor: [42000, 19000, 13500, 13500] });
    expect(result.items).toEqual({ status: 'mismatch', differenceMinor: 13500 });
  });

  it('flags a total that no rule explains and never proposes a new total', () => {
    const input = { ...base, taxMinor: 3725, totalMinor: 90000 };
    const result = reconcileReceipt(input);
    expect(result.status).toBe('mismatch');
    expect(result.total).toMatchObject({ status: 'mismatch', rule: null, expectedMinor: 78225, differenceMinor: 11775 });
    expect(input.totalMinor).toBe(90000);
  });

  it('respects the tolerance at its edge', () => {
    expect(reconcileReceipt({ ...base, totalMinor: 74500 + DEFAULT_TOLERANCE_MINOR }).status).toBe('matched');
    expect(reconcileReceipt({ ...base, totalMinor: 74500 + DEFAULT_TOLERANCE_MINOR + 1 }).status).toBe('mismatch');
    expect(reconcileReceipt({ ...base, totalMinor: 74501 }, 0).status).toBe('mismatch');
  });

  it('is incomplete without a total, or with nothing to compare it with', () => {
    expect(reconcileReceipt({ ...base, totalMinor: null }).status).toBe('incomplete');
    const nothing = reconcileReceipt({ ...base, itemTotalsMinor: [], subtotalMinor: null });
    expect(nothing.status).toBe('incomplete');
    expect(nothing.total.base).toBeNull();
  });

  it('counts negative item lines (line discounts)', () => {
    const result = reconcileReceipt({ ...base, itemTotalsMinor: [42000, 19000, 13500, -1000], subtotalMinor: 73500, totalMinor: 73500 });
    expect(result.status).toBe('matched');
    expect(result.itemsSumMinor).toBe(73500);
  });
});
