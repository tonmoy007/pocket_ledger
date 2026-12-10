import { daysUntilIncome, incomeCycle } from '@/domain/income/income-cycle';
import { detectBillCandidates, type HistoryEntry } from '@/domain/recurring/detection';

import { freelancer, salaried, student } from '../fixtures/personas/personas';

const NONE = { tracked: [], dismissed: new Set<string>() };

function entries(dates: readonly string[], amount: number | readonly number[], merchant: string | null, categoryId = 'cat_utilities'): HistoryEntry[] {
  return dates.map((date, i) => ({
    id: `${merchant ?? categoryId}-${i}`,
    date,
    amountMinor: typeof amount === 'number' ? amount : (amount[i] as number),
    merchant,
    merchantKey: merchant === null ? null : merchant.toLowerCase(),
    categoryId,
  }));
}

describe('recurring detection', () => {
  it('finds a monthly bill from three payments and predicts the next date', () => {
    const history = entries(['2026-09-05', '2026-10-06', '2026-11-05'], 120_000, 'Link3');
    const [candidate] = detectBillCandidates(history, { today: '2026-12-01', ...NONE });
    expect(candidate).toMatchObject({
      key: 'recurring:m:link3:monthly',
      merchant: 'Link3',
      frequency: 'monthly',
      typicalAmountMinor: 120_000,
      occurrences: 3,
      lastSeen: '2026-11-05',
      nextEstimated: '2026-12-05',
      usualDay: 5,
      confidence: 'medium',
      isVariable: false,
    });
  });

  it('needs at least three occurrences', () => {
    expect(detectBillCandidates(entries(['2026-10-05', '2026-11-05'], 120_000, 'Link3'), { today: '2026-12-01', ...NONE })).toEqual([]);
  });

  it('is high confidence with four steady payments, and rolls the next date past today', () => {
    const history = entries(['2026-07-15', '2026-08-15', '2026-09-15', '2026-10-15'], 80_000, 'Netflix');
    const [candidate] = detectBillCandidates(history, { today: '2026-11-20', ...NONE });
    expect(candidate?.confidence).toBe('high');
    expect(candidate?.nextEstimated).toBe('2026-12-15');
  });

  it('drops a pattern that stopped long ago', () => {
    const history = entries(['2026-01-05', '2026-02-05', '2026-03-05', '2026-04-05'], 80_000, 'Gym');
    expect(detectBillCandidates(history, { today: '2026-12-01', ...NONE })).toEqual([]);
  });

  it('marks a payee with a moving amount at a steady interval as variable', () => {
    const history = entries(['2026-08-20', '2026-09-21', '2026-10-20', '2026-11-22'], [150_000, 240_000, 190_000, 160_000], 'DESCO');
    const [candidate] = detectBillCandidates(history, { today: '2026-12-01', ...NONE });
    expect(candidate).toMatchObject({ isVariable: true, frequency: 'monthly', minAmountMinor: 150_000, maxAmountMinor: 240_000 });
  });

  it('leaves out tracked and dismissed patterns', () => {
    const history = entries(['2026-09-05', '2026-10-05', '2026-11-05'], 120_000, 'Link3');
    expect(detectBillCandidates(history, { today: '2026-12-01', tracked: [{ merchantKey: 'link3', categoryId: null }], dismissed: new Set() })).toEqual([]);
    expect(
      detectBillCandidates(history, { today: '2026-12-01', tracked: [], dismissed: new Set(['recurring:m:link3:monthly']) }),
    ).toEqual([]);
  });

  it('groups by category when there is no payee, only for similar amounts', () => {
    const history = [
      ...entries(['2026-09-01', '2026-10-01', '2026-11-01'], 500_000, null, 'cat_education'),
      ...entries(['2026-09-12', '2026-10-20', '2026-11-03'], [30_000, 2_000, 90_000], null, 'cat_education').map((entry) => ({ ...entry, id: `x${entry.id}` })),
    ];
    const [candidate] = detectBillCandidates(history, { today: '2026-12-01', ...NONE });
    expect(candidate).toMatchObject({ merchantKey: null, categoryId: 'cat_education', typicalAmountMinor: 500_000, occurrences: 3 });
  });

  describe('persona ledgers', () => {
    it('salaried: rent, internet, Netflix and electricity, nothing from daily spending', () => {
      const persona = salaried();
      const found = detectBillCandidates(persona.expenses, { today: persona.today, ...NONE });
      expect(found.map((candidate) => candidate.merchant).sort()).toEqual(['DESCO', 'Landlord Karim', 'Link3', 'Netflix']);
      expect(found.find((candidate) => candidate.merchant === 'DESCO')?.isVariable).toBe(true);
      expect(found.find((candidate) => candidate.merchant === 'Netflix')).toMatchObject({ confidence: 'high', nextEstimated: '2026-12-15' });
    });

    it('freelancer: only the weekly pack', () => {
      const persona = freelancer();
      const found = detectBillCandidates(persona.expenses, { today: persona.today, ...NONE });
      expect(found.map((candidate) => [candidate.merchant, candidate.frequency])).toEqual([['GP Weekly Pack', 'weekly']]);
    });

    it('student: no bills', () => {
      const persona = student();
      expect(detectBillCandidates(persona.expenses, { today: persona.today, ...NONE })).toEqual([]);
    });

    it('runs over a year of a busy ledger quickly', () => {
      const persona = salaried();
      const started = Date.now();
      detectBillCandidates(persona.expenses, { today: persona.today, ...NONE });
      expect(Date.now() - started).toBeLessThan(500);
    });
  });
});

describe('income cycle', () => {
  it('salaried: regular monthly pay on the 1st', () => {
    const persona = salaried();
    const cycle = incomeCycle(persona.incomes, persona.today, null);
    expect(cycle).toMatchObject({ kind: 'regular', frequency: 'monthly', payDay: 1, nextDate: '2027-01-01', usualAmountMinor: 6_500_000, late: false });
    expect(daysUntilIncome(cycle, persona.today)).toBe(22);
  });

  it('freelancer: a cautious estimate from the long gaps, never the average', () => {
    const persona = freelancer();
    const cycle = incomeCycle(persona.incomes, persona.today, null);
    expect(cycle.kind).toBe('irregular');
    if (cycle.kind !== 'irregular') return;
    const sorted = [...persona.incomes].sort((a, b) => (a.date < b.date ? -1 : 1));
    expect(cycle.lastDate).toBe(sorted[sorted.length - 1]?.date);
    expect(cycle.longGapDays).toBeGreaterThanOrEqual(12);
    expect(cycle.cautiousAmountMinor).toBeLessThanOrEqual(cycle.usualAmountMinor * 2);
  });

  it('student: three allowances on the 3rd are a regular cycle', () => {
    const persona = student();
    expect(incomeCycle(persona.incomes, persona.today, null)).toMatchObject({ kind: 'regular', payDay: 3, nextDate: '2027-01-03' });
  });

  it('asks when there is too little history', () => {
    expect(incomeCycle([{ date: '2026-11-01', amountMinor: 100 }], '2026-12-10', null)).toEqual({ kind: 'not_enough_data', basedOn: 1 });
    expect(daysUntilIncome({ kind: 'not_enough_data', basedOn: 0 }, '2026-12-10')).toBeNull();
  });

  it('a hand-set date wins while it is today or later', () => {
    const persona = salaried();
    expect(incomeCycle(persona.incomes, persona.today, '2026-12-28')).toMatchObject({ kind: 'hand_set', nextDate: '2026-12-28' });
    expect(incomeCycle(persona.incomes, persona.today, '2026-12-09').kind).toBe('regular');
  });

  it('is late when the expected day passed, and days until income stay at least 1', () => {
    const events = [
      { date: '2026-08-01', amountMinor: 5_000_000 },
      { date: '2026-09-01', amountMinor: 5_000_000 },
      { date: '2026-10-01', amountMinor: 5_000_000 },
    ];
    const cycle = incomeCycle(events, '2026-11-04', null);
    expect(cycle).toMatchObject({ kind: 'regular', nextDate: '2026-11-01', late: true });
    expect(daysUntilIncome(cycle, '2026-11-04')).toBe(1);
  });
});
