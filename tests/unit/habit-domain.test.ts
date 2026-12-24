import { buildBetaReport, untrackedShare } from '@/domain/beta/report';
import { isAfterCount, moneyOnHand, type CountAnchor, type MoneyMove } from '@/domain/habit/money-on-hand';
import { backdatedOffers, compareCount, needsRecheck, planSave, pocketCheckDue } from '@/domain/habit/pocket-check';
import { checkSplit, prefillSplit, sameAsLast, scaleDown, setPotAmount, splitPrompt, type Pot } from '@/domain/habit/pots';
import { reserve, roundDownToStep, todayNumber, type TodayInput } from '@/domain/habit/today-number';

const anchor: CountAnchor = { checkId: 'c1', asOfDate: '2026-12-05', countedAt: '2026-12-05T12:00:00.000Z', totalMinor: 100_000 };
const move = (patch: Partial<MoneyMove>): MoneyMove => ({
  id: 'm',
  kind: 'expense',
  amountMinor: 1_000,
  date: '2026-12-06',
  createdAt: '2026-12-06T08:00:00.000Z',
  checkId: null,
  ...patch,
});

describe('money on hand (SRS §23.3, D-49)', () => {
  it('counts entries after the count: a later date, or the same date saved later; never the count\'s own', () => {
    expect(isAfterCount(move({ date: '2026-12-06' }), anchor)).toBe(true);
    expect(isAfterCount(move({ date: '2026-12-05', createdAt: '2026-12-05T13:00:00.000Z' }), anchor)).toBe(true);
    expect(isAfterCount(move({ date: '2026-12-05', createdAt: '2026-12-05T11:00:00.000Z' }), anchor)).toBe(false);
    expect(isAfterCount(move({ date: '2026-12-04', createdAt: '2026-12-06T09:00:00.000Z' }), anchor)).toBe(false);
    expect(isAfterCount(move({ date: '2026-12-06', checkId: 'c1' }), anchor)).toBe(false);
  });

  it('adds income, borrowing, repayments and shop credit; takes expenses and lending', () => {
    const result = moneyOnHand({
      anchor,
      openingBalance: null,
      today: '2026-12-08',
      moves: [
        move({ id: 'a', kind: 'income', amountMinor: 50_000 }),
        move({ id: 'b', kind: 'expense', amountMinor: 20_000 }),
        move({ id: 'c', kind: 'borrowed', amountMinor: 5_000 }),
        move({ id: 'd', kind: 'repaid_to_me', amountMinor: 1_000 }),
        move({ id: 'e', kind: 'lent', amountMinor: 3_000 }),
        move({ id: 'f', kind: 'repaid_by_me', amountMinor: 2_000 }),
        move({ id: 'g', kind: 'shop_credit', amountMinor: 4_000 }),
        move({ id: 'later', kind: 'expense', amountMinor: 9_000, date: '2026-12-09' }),
      ],
    });
    expect(result).toMatchObject({ kind: 'counted', amountMinor: 135_000 });
    if (result.kind === 'counted') expect(result.after).not.toContain('later');
  });

  it('falls back to the opening balance without lending, and to "not enough data"', () => {
    const opening = moneyOnHand({
      anchor: null,
      openingBalance: { amountMinor: 10_000, date: '2026-12-01' },
      today: '2026-12-08',
      moves: [move({ kind: 'income', amountMinor: 5_000 }), move({ kind: 'lent', amountMinor: 3_000 }), move({ date: '2026-11-30' })],
    });
    expect(opening).toMatchObject({ kind: 'opening_balance', amountMinor: 15_000 });
    expect(moneyOnHand({ anchor: null, openingBalance: null, moves: [], today: '2026-12-08' })).toEqual({ kind: 'not_enough_data' });
  });
});

describe('Pocket Check rules (SRS §23.5.2)', () => {
  it('compares a count with what was expected', () => {
    expect(compareCount(500, null)).toEqual({ kind: 'baseline', countedMinor: 500 });
    expect(compareCount(500, 500)).toMatchObject({ kind: 'matches' });
    expect(compareCount(400, 500)).toMatchObject({ kind: 'untracked', gapMinor: 100 });
    expect(compareCount(600, 500)).toMatchObject({ kind: 'extra', extraMinor: 100 });
  });

  it('asks to recount above half the week, or above ৳500 when little was logged', () => {
    expect(needsRecheck(50_001, 0, 'BDT')).toBe(true);
    expect(needsRecheck(50_000, 0, 'BDT')).toBe(false);
    expect(needsRecheck(150_001, 300_000, 'BDT')).toBe(true);
    expect(needsRecheck(150_000, 300_000, 'BDT')).toBe(false);
  });

  it('fills the rest of the gap with "Don\'t know" and refuses parts above the gap', () => {
    const base = { checkId: 'c', counts: [{ placeId: 'p', amountMinor: 400 }], expectedMinor: 1_000, extra: null, confirmedRecheck: false };
    const planned = planSave({ ...base, parts: [{ kind: 'untracked', amountMinor: 100 }] }, 1_000);
    expect(planned).toMatchObject({ ok: true, plan: { parts: [{ kind: 'untracked', amountMinor: 100 }, { kind: 'untracked', amountMinor: 500 }] } });
    expect(planSave({ ...base, parts: [{ kind: 'untracked', amountMinor: 601 }] }, 1_000)).toEqual({ ok: false, error: 'PARTS_EXCEED_GAP' });
    expect(planSave({ ...base, counts: [base.counts[0] as { placeId: string; amountMinor: number }, { placeId: 'p', amountMinor: 1 }], parts: [] }, 1_000)).toEqual({
      ok: false,
      error: 'DUPLICATE_PLACE',
    });
  });

  it('shows the card on the chosen evening, not after a recent count or a dismissal', () => {
    const friday = { today: '2026-12-04', hour: 18, checkDay: 5, lastCheckDate: null, dismissedToday: false };
    expect(pocketCheckDue(friday)).toBe(true);
    expect(pocketCheckDue({ ...friday, hour: 10 })).toBe(false);
    expect(pocketCheckDue({ ...friday, today: '2026-12-05' })).toBe(false);
    expect(pocketCheckDue({ ...friday, lastCheckDate: '2026-12-03' })).toBe(false);
    expect(pocketCheckDue({ ...friday, lastCheckDate: '2026-11-27' })).toBe(true);
    expect(pocketCheckDue({ ...friday, dismissedToday: true })).toBe(false);
  });

  it('offers a backdated entry against its week, never beyond the untracked amount', () => {
    const offers = backdatedOffers(
      [{ checkId: 'c2', asOfDate: '2026-12-05', countedAt: '2026-12-05T12:00:00Z', fromDate: '2026-11-28', untracked: { transactionId: 'u', amountMinor: 1_000 } }],
      [
        { id: 'x', amountMinor: 700, date: '2026-12-03', createdAt: '2026-12-06T00:00:00Z', dismissed: false },
        { id: 'y', amountMinor: 700, date: '2026-12-02', createdAt: '2026-12-06T01:00:00Z', dismissed: false },
        { id: 'z', amountMinor: 700, date: '2026-11-20', createdAt: '2026-12-06T01:00:00Z', dismissed: false },
      ],
    );
    expect(offers.map((offer) => [offer.transactionId, offer.reduceByMinor])).toEqual([
      ['x', 700],
      ['y', 300],
    ]);
  });
});

describe('pots and Beton Din 60 (SRS §23.5.3)', () => {
  const pots: Pot[] = [
    { id: 'bills', name: 'Bills', kind: 'bills', sortOrder: 1, archivedAt: null },
    { id: 'family', name: 'Family', kind: 'family', sortOrder: 2, archivedAt: null },
    { id: 'me', name: 'Me', kind: 'personal', sortOrder: 3, archivedAt: null },
  ];
  const total = (items: readonly { amountMinor: number }[]) => items.reduce((sum, item) => sum + item.amountMinor, 0);

  it('opens the screen at 0.8 times the usual income, the link below it', () => {
    expect(splitPrompt(80, [100, 100, 100])).toBe('screen');
    expect(splitPrompt(79, [100, 100, 100])).toBe('link');
    expect(splitPrompt(1, [])).toBe('screen');
  });

  it('pre-fills bills, scales the last plan, and always sums to the income', () => {
    const fill = prefillSplit({ incomeMinor: 3_300_000, pots, billsDueMinor: 1_450_000, last: { incomeMinor: 3_000_000, allocations: [{ potId: 'family', amountMinor: 500_000 }] } });
    expect(fill).toEqual([
      { potId: 'bills', amountMinor: 1_450_000 },
      { potId: 'family', amountMinor: 550_000 },
      { potId: 'me', amountMinor: 1_300_000 },
    ]);
    const tight = prefillSplit({ incomeMinor: 1_000_000, pots, billsDueMinor: 1_450_000, last: null });
    expect(total(tight)).toBe(1_000_000);
    expect(tight[0]).toEqual({ potId: 'bills', amountMinor: 1_000_000 });
    const same = sameAsLast(3_000_001, pots, { incomeMinor: 3_000_000, allocations: [{ potId: 'bills', amountMinor: 1_000_000 }, { potId: 'family', amountMinor: 1 }] });
    expect(total(same)).toBe(3_000_001);
  });

  it('moves the difference to and from the personal pot only', () => {
    const start = [
      { potId: 'bills', amountMinor: 100 },
      { potId: 'family', amountMinor: 100 },
      { potId: 'me', amountMinor: 100 },
    ];
    expect(setPotAmount(start, pots, 'family', 150)).toEqual([
      { potId: 'bills', amountMinor: 100 },
      { potId: 'family', amountMinor: 150 },
      { potId: 'me', amountMinor: 50 },
    ]);
    expect(setPotAmount(start, pots, 'family', 201)).toBeNull();
    expect(setPotAmount(start, pots, 'me', 1)).toBeNull();
  });

  it('checks the sum exactly and scales without leaving integers', () => {
    expect(checkSplit({ incomeTransactionId: 'i', incomeAmountMinor: 10, allocations: [{ potId: 'a', amountMinor: 10 }] })).toBe('ok');
    expect(checkSplit({ incomeTransactionId: 'i', incomeAmountMinor: 10, allocations: [{ potId: 'a', amountMinor: 9 }] })).toBe('SUM_MISMATCH');
    expect(scaleDown(99_999_999_999, 99_999_999_999, 99_999_999_998)).toBe(100_000_000_000);
  });
});

describe('Aaj Koto? (SRS §23.5.1, D-50)', () => {
  const input: TodayInput = {
    currency: 'BDT',
    today: '2026-12-11',
    onHand: { kind: 'counted', amountMinor: 1_000_000, anchor, terms: { incomeMinor: 0, expenseMinor: 0, borrowedMinor: 0, repaidToMeMinor: 0, lentMinor: 0, repaidByMeMinor: 0, shopCreditMinor: 0 }, after: [] },
    firstEntryDate: '2026-09-01',
    income: { kind: 'regular', nextDate: '2027-01-01', late: false },
    pots: [],
    bills: [],
    spentTodayMinor: 0,
    dailySpend: [],
  };

  it('reserves each bill once and never the personal pot', () => {
    const lines = reserve(
      [
        { potId: 'b', name: 'Bills', kind: 'bills', allocatedMinor: 500, spentMinor: 100 },
        { potId: 'me', name: 'Me', kind: 'personal', allocatedMinor: 9_000, spentMinor: 0 },
      ],
      [
        { billId: 'r', name: 'Rent', dueDate: '2026-12-20', amountMinor: 700, potId: 'b' },
        { billId: 'n', name: 'Net', dueDate: '2026-12-20', amountMinor: 50, potId: 'me' },
        { billId: 'g', name: 'Gas', dueDate: '2026-12-20', amountMinor: 30, potId: null },
      ],
    );
    expect(lines.map((line) => [line.kind, line.amountMinor])).toEqual([
      ['pot', 700],
      ['bill', 50],
      ['bill', 30],
    ]);
  });

  it('rounds down to ৳10 and never divides by less than one day', () => {
    expect(roundDownToStep(26_190, 'BDT')).toBe(26_000);
    expect(roundDownToStep(-1, 'BDT')).toBe(-1_000);
    const today = todayNumber({ ...input, income: { kind: 'hand_set', nextDate: '2026-12-11', late: false } });
    expect(today).toMatchObject({ kind: 'ready', days: 1, allowanceMinor: 1_000_000 });
  });

  it('says nothing is spare when bills take everything, and shows a pace range with thin history', () => {
    const covered = todayNumber({ ...input, bills: [{ billId: 'r', name: 'Rent', dueDate: '2026-12-20', amountMinor: 2_000_000, potId: null }] });
    expect(covered).toMatchObject({ kind: 'ready', nothingSpare: true });
    const thin = todayNumber({ ...input, firstEntryDate: '2026-11-20', dailySpend: [10_000, 20_000, 30_000, 40_000] });
    expect(thin).toMatchObject({ kind: 'ready', pace: { lowDays: 33, highDays: 100 } });
  });
});

describe('beta report (docs/beta)', () => {
  it('holds counts and a coarse share only', () => {
    expect(untrackedShare(0, 0)).toBe('no_spending');
    expect(untrackedShare(0, 100)).toBe('none');
    expect(untrackedShare(9, 100)).toBe('under_10');
    expect(untrackedShare(30, 100)).toBe('from_10_to_30');
    expect(untrackedShare(31, 100)).toBe('over_30');
    const text = buildBetaReport(
      { appVersion: '0.2.0', schemaVersion: 8, platform: 'android', osVersion: '34', language: 'en', entries: 12, checks: 2, splits: 1, billsPaid: 3, share: 'under_10' },
      { title: 'T', app: 'App', phone: 'Phone', window: 'W', entries: 'E', checks: 'C', splits: 'S', billsPaid: 'B', share: 'U', shareValue: 'under 10%', notes: 'N' },
      '  slow scan  ',
    );
    expect(text).toContain('App: 0.2.0 (db 8, en)');
    expect(text.endsWith('N:\nslow scan')).toBe(true);
    expect(text).not.toMatch(/৳/);
  });
});
