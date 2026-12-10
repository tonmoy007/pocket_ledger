import { planOccurrences, usualAmount, findLikelyPayment, showsCard, dueStage, newBillInputSchema } from '@/domain/recurring/bill';
import { addMonthsClamped, dueDatesBetween, nextDueOnOrAfter, timesPerYear } from '@/domain/recurring/schedule';
import { medianInt, percentileInt, steadyInterval } from '@/domain/recurring/stats';

describe('schedule', () => {
  it('keeps a month-end anchor at the end of shorter months', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2026-11-30', 2)).toBe('2027-01-30');
    expect(addMonthsClamped('2026-12-15', -12)).toBe('2025-12-15');
  });

  it('counts monthly dates from the anchor, so a 31st returns after February', () => {
    const schedule = { frequency: 'monthly' as const, intervalDays: null, anchor: '2027-01-31' };
    expect(dueDatesBetween(schedule, null, '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(dueDatesBetween(schedule, '2027-02-28', '2027-03-31')).toEqual(['2027-03-31']);
  });

  it('handles weekly, quarterly, yearly and custom schedules', () => {
    expect(dueDatesBetween({ frequency: 'weekly', intervalDays: null, anchor: '2026-12-01' }, null, '2026-12-20')).toEqual([
      '2026-12-01',
      '2026-12-08',
      '2026-12-15',
    ]);
    expect(dueDatesBetween({ frequency: 'quarterly', intervalDays: null, anchor: '2026-01-10' }, '2026-01-10', '2026-12-31')).toEqual([
      '2026-04-10',
      '2026-07-10',
      '2026-10-10',
    ]);
    expect(dueDatesBetween({ frequency: 'yearly', intervalDays: null, anchor: '2024-02-29' }, null, '2026-03-01')).toEqual([
      '2024-02-29',
      '2025-02-28',
      '2026-02-28',
    ]);
    expect(dueDatesBetween({ frequency: 'custom', intervalDays: 10, anchor: '2026-12-01' }, null, '2026-12-25')).toEqual([
      '2026-12-01',
      '2026-12-11',
      '2026-12-21',
    ]);
  });

  it('finds the next due date on or after a day, also far from the anchor', () => {
    const schedule = { frequency: 'monthly' as const, intervalDays: null, anchor: '2020-03-05' };
    expect(nextDueOnOrAfter(schedule, '2026-12-06')).toBe('2027-01-05');
    expect(nextDueOnOrAfter(schedule, '2026-12-05')).toBe('2026-12-05');
    expect(nextDueOnOrAfter(schedule, '2019-01-01')).toBe('2020-03-05');
  });

  it('gives how many times a year a bill is due', () => {
    expect(timesPerYear('monthly', null)).toBe(12);
    expect(timesPerYear('weekly', null)).toBe(52);
    expect(timesPerYear('custom', 14)).toBe(26);
  });
});

describe('integer statistics', () => {
  it('medians and percentiles stay integers', () => {
    expect(medianInt([3, 1, 2])).toBe(2);
    expect(medianInt([100, 101])).toBe(100);
    expect(percentileInt([10, 20, 30, 40], 75)).toBe(30);
    expect(percentileInt([10, 20, 30, 40], 25)).toBe(10);
  });

  it('needs two gaps and three quarters of them alike for a steady interval', () => {
    expect(steadyInterval([30])).toBeNull();
    expect(steadyInterval([30, 31])).toEqual({ kind: 'monthly', fitting: 2 });
    expect(steadyInterval([30, 31, 29, 60])).toEqual({ kind: 'monthly', fitting: 3 });
    expect(steadyInterval([30, 60, 90])).toBeNull();
  });
});

describe('planOccurrences', () => {
  const bill = { frequency: 'monthly' as const, intervalDays: null, anchorDate: '2026-09-05', remindDaysBefore: 3 };

  it('writes rows up to today plus the lead time; only the newest past one stays open', () => {
    const plan = planOccurrences(bill, { latestDueDate: null, openPast: [] }, '2026-12-03');
    expect(plan.create).toEqual([
      { dueDate: '2026-09-05', state: 'lapsed' },
      { dueDate: '2026-10-05', state: 'lapsed' },
      { dueDate: '2026-11-05', state: 'open' },
      { dueDate: '2026-12-05', state: 'open' },
    ]);
    expect(plan.lapse).toEqual([]);
    expect(plan.nextDueDate).toBe('2027-01-05');
  });

  it('lapses an older open row once a newer due date has passed', () => {
    const plan = planOccurrences(bill, { latestDueDate: '2026-11-05', openPast: [{ id: 'o1', dueDate: '2026-11-05' }] }, '2026-12-06');
    expect(plan.create).toEqual([{ dueDate: '2026-12-05', state: 'open' }]);
    expect(plan.lapse).toEqual(['o1']);
  });

  it('writes nothing new before the lead time', () => {
    const plan = planOccurrences(bill, { latestDueDate: '2026-12-05', openPast: [] }, '2026-12-20');
    expect(plan.create).toEqual([]);
    expect(plan.nextDueDate).toBe('2027-01-05');
  });

  it('starts with the anchor when it is still far away', () => {
    const plan = planOccurrences({ ...bill, anchorDate: '2027-02-01' }, { latestDueDate: null, openPast: [] }, '2026-12-10');
    expect(plan.create).toEqual([]);
    expect(plan.nextDueDate).toBe('2027-02-01');
  });
});

describe('usual amount and matching', () => {
  it('falls back to the amount the user set, then uses the median of the last six payments', () => {
    expect(usualAmount({ amountMinor: 120000, isVariable: false }, [])).toMatchObject({ amountMinor: 120000, basedOn: 0, isVariable: false });
    const usual = usualAmount({ amountMinor: 120000, isVariable: false }, [150000, 90000, 110000, 1, 1, 1, 999999999]);
    expect(usual.basedOn).toBe(6);
    expect(usual.isVariable).toBe(true);
  });

  it('offers an entry of the same payee within 5 days and 10%, nearest date first', () => {
    const usual = usualAmount({ amountMinor: 120000, isVariable: false }, []);
    const bill = { merchantKey: 'link3', categoryId: 'cat_utilities' };
    const candidates = [
      { id: 'far', date: '2026-12-12', amountMinor: 120000, merchantKey: 'link3', categoryId: 'cat_utilities' },
      { id: 'near', date: '2026-12-04', amountMinor: 125000, merchantKey: 'link3', categoryId: 'cat_utilities' },
      { id: 'other', date: '2026-12-05', amountMinor: 120000, merchantKey: 'agora', categoryId: 'cat_utilities' },
      { id: 'big', date: '2026-12-05', amountMinor: 140000, merchantKey: 'link3', categoryId: 'cat_utilities' },
    ];
    expect(findLikelyPayment(bill, '2026-12-05', usual, candidates)?.id).toBe('near');
    expect(findLikelyPayment(bill, '2026-12-20', usual, candidates)).toBeNull();
  });

  it('matches by category when the bill has no payee, and uses the range for a variable bill', () => {
    const usual = usualAmount({ amountMinor: 100000, isVariable: true }, [80000, 120000, 100000]);
    const bill = { merchantKey: null, categoryId: 'cat_utilities' };
    const entry = { id: 'e', date: '2026-12-06', amountMinor: 130000, merchantKey: 'desco', categoryId: 'cat_utilities' };
    expect(findLikelyPayment(bill, '2026-12-05', usual, [entry])?.id).toBe('e');
    expect(findLikelyPayment(bill, '2026-12-05', usual, [{ ...entry, amountMinor: 140000 }])).toBeNull();
  });

  it('shows a card from the lead time until three days late', () => {
    expect(showsCard('2026-12-10', 3, '2026-12-06')).toBe(false);
    expect(showsCard('2026-12-10', 3, '2026-12-07')).toBe(true);
    expect(showsCard('2026-12-10', 3, '2026-12-13')).toBe(true);
    expect(showsCard('2026-12-10', 3, '2026-12-14')).toBe(false);
    expect(dueStage('2026-12-10', '2026-12-10')).toBe('due_today');
    expect(dueStage('2026-12-10', '2026-12-11')).toBe('overdue');
  });
});

describe('bill input', () => {
  const base = {
    id: 'b1',
    origin: 'manual',
    name: '  Internet   bill ',
    amountMinor: 120000,
    categoryId: 'cat_utilities',
    merchant: ' ',
    frequency: 'monthly',
    intervalDays: null,
    nextDueDate: '2026-12-05',
    isVariable: false,
    remindDaysBefore: 3,
  };

  it('normalizes text and accepts a valid bill', () => {
    const parsed = newBillInputSchema.parse(base);
    expect(parsed.name).toBe('Internet bill');
    expect(parsed.merchant).toBeNull();
  });

  it('refuses an interval on a non-custom bill, a missing one on a custom bill, and bad values', () => {
    expect(newBillInputSchema.safeParse({ ...base, intervalDays: 10 }).success).toBe(false);
    expect(newBillInputSchema.safeParse({ ...base, frequency: 'custom' }).success).toBe(false);
    expect(newBillInputSchema.safeParse({ ...base, frequency: 'custom', intervalDays: 10 }).success).toBe(true);
    expect(newBillInputSchema.safeParse({ ...base, amountMinor: 1.5 }).success).toBe(false);
    expect(newBillInputSchema.safeParse({ ...base, nextDueDate: '2026-02-30' }).success).toBe(false);
    expect(newBillInputSchema.safeParse({ ...base, remindDaysBefore: 15 }).success).toBe(false);
    expect(newBillInputSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });
});
