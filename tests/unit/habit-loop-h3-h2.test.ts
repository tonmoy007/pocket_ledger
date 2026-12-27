import { ageWeeks, bakiCard, balances, newIouInputSchema, openSide, partyBalance, repaymentProblem, totals, type IouRecord, type Party } from '@/domain/habit/baki';
import { coverageSignal, planningSignal, preparednessSignal, runwaySignal, worthSignal } from '@/domain/habit/how-am-i-doing';
import {
  bundledDates,
  cardDue,
  lastYearCost,
  nextOccurrence,
  occurrences,
  previousOccurrence,
  weeklyAmount,
  zakatOf,
  type Occasion,
} from '@/domain/habit/occasions';
import { dateIn, draftOf, readPastedMessage, type PastedMessage } from '@/domain/habit/paste-message';
import { endsOn, newRuleInputSchema, ruleProgress, suggestedWeeklyCap, type HabitRule } from '@/domain/habit/rules';
import { factKey, pickStory, scoreFacts, type StoryFact } from '@/domain/habit/weekly-story';
import { askOn, dueWish, equivalents, newWishInputSchema, type Wish } from '@/domain/habit/wishes';
import { isAskable, pickWorthIt, worthSummaries, type WorthCandidate } from '@/domain/habit/worth-it';

const TODAY = '2026-12-10';

function iou(id: string, partyId: string, kind: IouRecord['kind'], amountMinor: number, date: string): IouRecord {
  return { id, partyId, kind, amountMinor, date, note: null, transactionId: null, createdAt: `${date}T10:00:00.000Z` };
}

describe('Baki Khata (SRS §23.5.7)', () => {
  const rahim: Party = { id: 'p1', name: 'Rahim', kind: 'person' };
  const shop: Party = { id: 'p2', name: 'Karim Store', kind: 'shop' };

  it('matches repayments to the oldest amounts first, so the age is the oldest still open', () => {
    const side = openSide([iou('a', 'p1', 'lent', 50_000, '2026-10-01'), iou('b', 'p1', 'lent', 30_000, '2026-11-20')], [iou('c', 'p1', 'repaid_to_me', 60_000, '2026-12-01')], TODAY);
    expect(side).toEqual({ openMinor: 20_000, since: '2026-11-20', ageDays: 20 });
  });

  it('never goes negative when more comes back than was owed', () => {
    expect(openSide([iou('a', 'p1', 'lent', 1_000, '2026-12-01')], [iou('b', 'p1', 'repaid_to_me', 5_000, '2026-12-02')], TODAY)).toEqual({ openMinor: 0, since: null, ageDays: 0 });
  });

  it('keeps the two sides apart and counts shop credit as owed by the user', () => {
    const records = [
      iou('a', 'p1', 'lent', 50_000, '2026-10-01'),
      iou('b', 'p1', 'borrowed', 10_000, '2026-12-05'),
      iou('c', 'p2', 'shop_credit', 7_500, '2026-12-01'),
      iou('d', 'p2', 'repaid_by_me', 2_500, '2026-12-08'),
    ];
    const list = balances([rahim, shop], records, TODAY);
    expect(list.map((item) => [item.party.id, item.owesMe.openMinor, item.iOwe.openMinor])).toEqual([
      ['p2', 0, 5_000],
      ['p1', 50_000, 10_000],
    ]);
    expect(totals(list)).toEqual({ owedToMeMinor: 50_000, iOweMinor: 10_000, shopCreditMinor: 5_000 });
  });

  it('ignores records dated after today', () => {
    expect(partyBalance(rahim, [iou('a', 'p1', 'lent', 1_000, '2026-12-20')], TODAY).recordCount).toBe(0);
  });

  it('refuses a repayment with nothing open or above what is open', () => {
    const balance = partyBalance(rahim, [iou('a', 'p1', 'lent', 1_000, '2026-12-01')], TODAY);
    expect(repaymentProblem('repaid_to_me', 1_000, balance)).toBeNull();
    expect(repaymentProblem('repaid_to_me', 1_001, balance)).toBe('MORE_THAN_OPEN');
    expect(repaymentProblem('repaid_by_me', 100, balance)).toBe('NOTHING_OPEN');
    expect(repaymentProblem('repaid_to_me', 100, null)).toBe('NOTHING_OPEN');
    expect(repaymentProblem('lent', 100, null)).toBeNull();
  });

  it('shows a quiet card only for money owed to the user after four weeks, unless snoozed', () => {
    const records = [iou('a', 'p1', 'lent', 1_000, '2026-11-12'), iou('b', 'p2', 'shop_credit', 9_000, '2026-10-01')];
    const list = balances([rahim, shop], records, TODAY);
    expect(bakiCard(list, new Set())?.party.id).toBe('p1');
    expect(bakiCard(list, new Set(['p1']))).toBeNull();
    expect(bakiCard(balances([rahim], [iou('a', 'p1', 'lent', 1_000, '2026-11-20')], TODAY), new Set())).toBeNull();
  });

  it('validates input: a party by id or name, positive whole poisha, a real date', () => {
    const base = { id: 'i1', kind: 'lent', partyId: null, partyName: 'Rahim', amountMinor: 1_000, date: TODAY, note: '  ' };
    expect(newIouInputSchema.parse(base)).toMatchObject({ partyKind: 'person', note: null });
    expect(newIouInputSchema.safeParse({ ...base, partyName: null }).success).toBe(false);
    expect(newIouInputSchema.safeParse({ ...base, amountMinor: 10.5 }).success).toBe(false);
    expect(newIouInputSchema.safeParse({ ...base, kind: 'shop_credit' }).success).toBe(false);
    expect(newIouInputSchema.safeParse({ ...base, date: '2026-02-30' }).success).toBe(false);
    expect(ageWeeks(20)).toBe(2);
  });
});

describe('Paste-a-Message (SRS §23.5.12)', () => {
  const bkashPayment = 'Payment Tk 1,250.00 to Shwapno Gulshan is successful. Fee Tk 0.00. Balance Tk 4,310.50. TrxID BKL4XQ9Z2A at 08/12/2026 14:32';
  const bkashSend = 'Send Money Tk 500.00 to 01712345678 successful. Ref Rent. Fee Tk 5.00. Balance Tk 3,805.50. TrxID BKM1A2B3C4 at 09/12/2026 10:01';
  const bkashReceived = 'You have received Tk 2,000.00 from 01812345678. Ref salary. Fee Tk 0.00. Balance Tk 5,805.50. TrxID BKN5D6E7F8 at 10/12/2026 09:00';
  const bkashCashOut = 'Cash Out Tk 3,000.00 to 01912345678 successful. Fee Tk 55.50. Balance Tk 2,750.00. TrxID BKO9G8H7J6 at 10/12/2026 11:00';
  const nagad = 'Send Money Successful.\nAmount: Tk 700.00\nReceiver: 01711111111\nTxnID: 71ABCDEF\nCharge: Tk 3.50\nBalance: Tk 900.00\n05/12/2026 18:20';
  const bank = 'Your A/C XXXX1234 is debited by BDT 4,500.00 at DARAZ ONLINE on 07-Dec-2026. Avl Bal BDT 20,000.00';

  function read(text: string): PastedMessage {
    const result = readPastedMessage(text);
    if (result.status !== 'read') throw new Error(`not read: ${result.status}`);
    return result.message;
  }

  it('reads a bKash payment: amount, shop, date and reference, no fee', () => {
    expect(read(bkashPayment)).toEqual({
      provider: 'bkash',
      kind: 'payment',
      amountMinor: 125_000,
      amountText: '1,250.00',
      feeMinor: 0,
      counterparty: 'Shwapno Gulshan',
      date: '2026-12-08',
      reference: 'bkash:BKL4XQ9Z2A',
    });
  });

  it('offers a send-money fee and never adds it silently', () => {
    const draft = draftOf(read(bkashSend), TODAY);
    expect(draft).toEqual({ type: 'expense', amountMinor: 50_000, merchant: '01712345678', date: '2026-12-09', feeMinor: 500, feeOnly: false, provider: 'bkash', move: { direction: 'out', amountMinor: 50_000, chargeMinor: 500 } });
  });

  it('turns money received into income', () => {
    expect(draftOf(read(bkashReceived), TODAY)).toMatchObject({ type: 'income', amountMinor: 200_000, feeMinor: null });
  });

  it('records only the fee of a cash out (the user moved their own money)', () => {
    expect(draftOf(read(bkashCashOut), TODAY)).toEqual({ type: 'expense', amountMinor: 5_550, merchant: '01912345678', date: TODAY, feeMinor: null, feeOnly: true, provider: 'bkash', move: { direction: 'out', amountMinor: 300_000, chargeMinor: 5_550 } });
  });

  it('reads a Nagad message with its charge and TxnID', () => {
    expect(read(nagad)).toMatchObject({ provider: 'nagad', kind: 'send_money', amountMinor: 70_000, feeMinor: 350, counterparty: '01711111111', reference: 'nagad:71ABCDEF', date: '2026-12-05' });
  });

  it('reads a bank debit with a named month', () => {
    expect(read(bank)).toMatchObject({ provider: 'bank', kind: 'bank_debit', amountMinor: 450_000, counterparty: 'DARAZ ONLINE', date: '2026-12-07', reference: null });
  });

  it('reads Bengali digits', () => {
    expect(read('Payment Tk ১২০.০০ to Cafe is successful. TrxID BKX1234567')).toMatchObject({ amountMinor: 12_000, amountText: '120.00' });
  });

  it('refuses empty, too long and unknown text without guessing', () => {
    expect(readPastedMessage('   ').status).toBe('empty');
    expect(readPastedMessage('x'.repeat(1_001)).status).toBe('too_long');
    expect(readPastedMessage('Hello, call me later about the 500 taka').status).toBe('unknown');
    expect(readPastedMessage('Payment Tk 0.00 to Cafe is successful.').status).toBe('unknown');
  });

  it('drops a future date and keeps the day the user picked', () => {
    expect(draftOf(read(bkashPayment.replace('08/12/2026', '25/12/2026')), TODAY).date).toBeNull();
    expect(dateIn('on 31/02/2026')).toBeNull();
  });
});

describe('48-Ghonta List (SRS §23.5.10)', () => {
  const wish = (id: string, addedOn: string, extra: Partial<Wish> = {}): Wish => ({ id, name: 'Shoes', amountMinor: 300_000, note: null, addedOn, state: 'waiting', remindedOn: null, transactionId: null, ...extra });

  it('asks two days later, oldest first, once', () => {
    expect(askOn({ addedOn: '2026-12-08' })).toBe('2026-12-10');
    expect(dueWish([wish('b', '2026-12-08'), wish('a', '2026-12-01'), wish('c', '2026-12-09')], TODAY)?.id).toBe('a');
    expect(dueWish([wish('a', '2026-12-01', { remindedOn: '2026-12-03' }), wish('b', '2026-12-01', { state: 'bought' })], TODAY)).toBeNull();
  });

  it('compares with days of the daily number and the pot it would take', () => {
    const pots = [
      { name: 'Bills', kind: 'bills', amountMinor: 100_000 },
      { name: 'Eid', kind: 'occasion', amountMinor: 1_000_000 },
      { name: 'Family', kind: 'family', amountMinor: 250_000 },
    ];
    expect(equivalents(300_000, 50_000, pots)).toEqual([
      { kind: 'days', days: 6 },
      { kind: 'whole_pot', potName: 'Family', potKind: 'family' },
    ]);
    expect(equivalents(300_000, null, pots.slice(0, 2))).toEqual([{ kind: 'share_of_pot', potName: 'Eid', potKind: 'occasion', percent: 30 }]);
    expect(equivalents(100, 50_000, [{ name: 'Eid', kind: 'occasion', amountMinor: 1_000_000 }])).toEqual([]);
  });

  it('validates a wish', () => {
    expect(newWishInputSchema.safeParse({ id: 'w', name: ' ', amountMinor: 100, note: null }).success).toBe(false);
    expect(newWishInputSchema.parse({ id: 'w', name: ' Shoes ', amountMinor: 100, note: '' })).toEqual({ id: 'w', name: 'Shoes', amountMinor: 100, note: null });
  });
});

describe('Worth it? (SRS §23.5.9)', () => {
  const candidate = (id: string, amountMinor: number, extra: Partial<WorthCandidate> = {}): WorthCandidate => ({
    id,
    amountMinor,
    categoryId: 'cat_food',
    merchantKey: null,
    spendClass: null,
    source: 'manual',
    date: '2026-12-09',
    createdAt: `2026-12-09T0${id.length}:00:00Z`,
    tagged: false,
    ...extra,
  });

  it('never asks about essentials, bills, reconciliation, untracked money or a tagged entry', () => {
    expect(isAskable(candidate('a', 1, { spendClass: 'essential' }))).toBe(false);
    expect(isAskable(candidate('a', 1, { source: 'recurring' }))).toBe(false);
    expect(isAskable(candidate('a', 1, { source: 'reconcile' }))).toBe(false);
    expect(isAskable(candidate('a', 1, { categoryId: 'cat_untracked' }))).toBe(false);
    expect(isAskable(candidate('a', 1, { tagged: true }))).toBe(false);
    expect(isAskable(candidate('a', 1, { spendClass: 'neutral' }))).toBe(true);
  });

  it('picks the three largest, not the same shop twice in a row', () => {
    const picked = pickWorthIt([
      candidate('a', 900, { merchantKey: 'cafe' }),
      candidate('b', 800, { merchantKey: 'cafe' }),
      candidate('c', 700, { merchantKey: 'shop' }),
      candidate('d', 600),
      candidate('e', 5_000, { spendClass: 'essential' }),
    ]);
    expect(picked.map((item) => item.id)).toEqual(['a', 'c', 'b']);
  });

  it('summarises a category only from eight tags', () => {
    const tags = Array.from({ length: 8 }, (_, index) => ({ categoryId: 'cat_food', worthIt: index < 6 }));
    expect(worthSummaries([...tags, { categoryId: 'cat_fun', worthIt: true }])).toEqual([{ categoryId: 'cat_food', worth: 6, total: 8 }]);
  });
});

describe('Nijer Niyom (SRS §23.5.6)', () => {
  const rule = (ruleType: HabitRule['ruleType'], capMinor: number | null): HabitRule => ({
    id: 'r',
    ruleType,
    categoryId: 'cat_food',
    merchantKey: null,
    merchant: null,
    capMinor,
    startsOn: '2026-12-07',
    endsOn: endsOn('2026-12-07'),
    status: 'active',
  });
  const spends = [
    { date: '2026-12-07', amountMinor: 20_000 },
    { date: '2026-12-08', amountMinor: 60_000 },
    { date: '2026-12-09', amountMinor: 0 },
  ];

  it('runs seven days and counts held days without a streak', () => {
    expect(endsOn('2026-12-07')).toBe('2026-12-13');
    const progress = ruleProgress(rule('daily_cap', 50_000), spends, TODAY);
    expect(progress.daysSoFar).toBe(4);
    expect(progress.keptDays).toBe(3);
    expect(progress.days.map((day) => day.kept)).toEqual([true, false, true, true]);
    expect(progress.finished).toBe(false);
  });

  it('checks each rule type its own way', () => {
    expect(ruleProgress(rule('per_purchase_cap', 30_000), spends, TODAY).keptDays).toBe(3);
    const weekly = ruleProgress(rule('weekly_cap', 70_000), spends, TODAY);
    expect(weekly.weekSpentMinor).toBe(80_000);
    expect(weekly.days.map((day) => day.kept)).toEqual([true, false, false, false]);
    expect(ruleProgress(rule('no_spend_day', null), spends, TODAY).keptDays).toBe(2);
    expect(ruleProgress(rule('daily_cap', 1), [], '2026-12-20')).toMatchObject({ daysSoFar: 7, keptDays: 7, finished: true });
  });

  it('suggests a cap from the usual week, rounded down to ৳50, never above it', () => {
    expect(suggestedWeeklyCap(123_456, 'BDT')).toBe(120_000);
    expect(suggestedWeeklyCap(4_999, 'BDT')).toBeNull();
  });

  it('needs one target and a cap except for a no-spend rule', () => {
    const base = { id: 'r', ruleType: 'weekly_cap', categoryId: 'cat_food', merchant: null, capMinor: 10_000, startsOn: TODAY };
    expect(newRuleInputSchema.safeParse(base).success).toBe(true);
    expect(newRuleInputSchema.safeParse({ ...base, merchant: 'Cafe' }).success).toBe(false);
    expect(newRuleInputSchema.safeParse({ ...base, categoryId: null }).success).toBe(false);
    expect(newRuleInputSchema.safeParse({ ...base, ruleType: 'no_spend_day' }).success).toBe(false);
    expect(newRuleInputSchema.safeParse({ ...base, ruleType: 'no_spend_day', capMinor: null }).success).toBe(true);
  });
});

describe('Occasions and Eid Tohobil (SRS §23.5.4)', () => {
  const eid: Occasion = { id: 'o', bundledKey: 'eid_ul_fitr', name: null, enabled: true, dateOverride: null, repeatsYearly: true, potId: null };

  it('reads bundled and fixed dates', () => {
    expect(bundledDates('eid_ul_fitr', '2027-01-01', '2027-12-31')).toEqual(['2027-03-10']);
    expect(bundledDates('pohela_boishakh', '2026-01-01', '2027-12-31')).toEqual(['2026-04-14', '2027-04-14']);
    expect(nextOccurrence(eid, TODAY)).toBe('2027-03-10');
    expect(previousOccurrence(eid, '2027-03-10')).toBe('2026-03-21');
  });

  it("lets the user's date replace the estimate", () => {
    const moved = { ...eid, dateOverride: '2027-03-11' };
    expect(occurrences(moved, '2027-01-01', '2027-12-31')).toEqual(['2027-03-11']);
    expect(nextOccurrence({ ...eid, bundledKey: null, name: 'Wedding', dateOverride: '2026-02-14', repeatsYearly: true }, TODAY)).toBe('2027-02-14');
    expect(nextOccurrence({ ...eid, bundledKey: null, name: 'Trip', dateOverride: '2026-02-14', repeatsYearly: false }, TODAY)).toBeNull();
  });

  it('rounds the weekly amount up to ৳50', () => {
    expect(weeklyAmount(1_000_000, TODAY, '2027-03-10', 'BDT')).toBe(80_000);
    expect(weeklyAmount(10_000, TODAY, '2026-12-11', 'BDT')).toBe(10_000);
  });

  it('shows the card from 12 weeks before, not once a fund covers the date', () => {
    expect(cardDue('2027-03-10', '2026-12-10', null)).toBe(false);
    expect(cardDue('2027-03-10', '2026-12-20', null)).toBe(true);
    expect(cardDue('2027-03-10', '2026-12-20', '2027-03-11')).toBe(false);
    expect(cardDue('2027-03-10', '2027-03-11', null)).toBe(false);
  });

  it("works out last year's extra spending and preselects the largest entries", () => {
    const cost = lastYearCost('2026-03-21', [
      { id: 'a', date: '2026-03-15', amountMinor: 500_000, categoryId: 'cat_shopping' },
      { id: 'b', date: '2026-03-18', amountMinor: 200_000, categoryId: 'cat_food' },
      { id: 'c', date: '2026-03-10', amountMinor: 50_000, categoryId: 'cat_food' },
      { id: 'd', date: '2026-01-01', amountMinor: 900_000, categoryId: 'cat_food' },
    ], 600_000, 60);
    expect(cost).toMatchObject({ extraMinor: 500_000, baselinePerDayMinor: 10_000, preselected: ['a'] });
    expect(cost?.entries.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(lastYearCost('2026-03-21', [], 0, 30)).toBeNull();
  });

  it('works out zakat at 2.5% in whole poisha', () => {
    expect(zakatOf(10_000_000)).toBe(250_000);
    expect(zakatOf(1_999)).toBe(50);
    expect(zakatOf(0)).toBe(0);
  });
});

describe('Shaptahik Golpo (SRS §23.5.8)', () => {
  const facts: StoryFact[] = [
    { type: 'week_total', direction: 'down', currentMinor: 400_000, baselineMinor: 500_000, changePercent: -20 },
    { type: 'category_up', categoryId: 'cat_food', currentMinor: 300_000, baselineMinor: 150_000, changePercent: 100 },
    { type: 'counted', checks: 1 },
    { type: 'bills_paid', count: 2 },
  ];

  it('shows no story with fewer than three facts', () => {
    expect(pickStory(scoreFacts(facts.slice(0, 2), new Set()))).toEqual({ status: 'not_enough', found: 2 });
  });

  it('shows three facts, leads with a gentle one, and scores novelty', () => {
    const story = pickStory(scoreFacts(facts, new Set()));
    if (story.status !== 'ready') throw new Error('expected a story');
    expect(story.facts).toHaveLength(3);
    expect(story.facts[0]?.tone).not.toBe('watch');
    const seen = scoreFacts(facts, new Set([factKey(facts[0] as StoryFact)]));
    expect((seen[0]?.score ?? 0) < (scoreFacts(facts, new Set())[0]?.score ?? 0)).toBe(true);
  });

  it("follows a valid order from the card orderer and ignores an invalid one", () => {
    const scored = scoreFacts(facts, new Set());
    const plain = pickStory(scored);
    const bad = pickStory(scored, [0, 0, 1]);
    expect(bad).toEqual(plain);
    const ordered = pickStory(scored, [3, 2, 1]);
    if (ordered.status !== 'ready' || plain.status !== 'ready') throw new Error('expected stories');
    expect(new Set(ordered.facts.map((fact) => fact.key))).toEqual(new Set([3, 2, 1].map((index) => plain.candidates[index]?.key)));
  });
});

describe('How am I doing (SRS §23.8)', () => {
  it('says not enough data below each minimum', () => {
    expect(coverageSignal([{ date: TODAY, untrackedMinor: 1, loggedMinor: 9 }]).status).toBe('not_enough_data');
    expect(planningSignal([]).status).toBe('not_enough_data');
    expect(preparednessSignal([], TODAY).status).toBe('not_enough_data');
    expect(worthSignal([{ from: TODAY, worth: 1, total: 1 }]).status).toBe('not_enough_data');
    expect(runwaySignal([], new Map(), new Map()).status).toBe('not_enough_data');
  });

  it('computes whole-percent trends', () => {
    expect(coverageSignal([
      { date: '2026-12-01', untrackedMinor: 1_000, loggedMinor: 9_000 },
      { date: '2026-12-08', untrackedMinor: 500, loggedMinor: 9_500 },
    ])).toEqual({ status: 'ready', latest: 5, points: [{ label: '2026-12-01', value: 10 }, { label: '2026-12-08', value: 5 }] });
    const planning = planningSignal([
      { date: '2026-10-01', savedAt: '2026-10-01T08:00:00Z', splitAt: '2026-10-01T09:00:00Z' },
      { date: '2026-11-01', savedAt: '2026-11-01T08:00:00Z', splitAt: '2026-11-03T09:00:00Z' },
      { date: '2026-12-01', savedAt: '2026-12-01T08:00:00Z', splitAt: null },
    ]);
    expect(planning).toMatchObject({ status: 'ready', latest: 33 });
    expect(preparednessSignal([{ date: '2026-12-20', targetMinor: 10_000, plannedByThenMinor: 15_000 }], TODAY)).toMatchObject({ status: 'ready', latest: 100 });
  });
});
