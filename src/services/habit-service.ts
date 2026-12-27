import { readLedgerCurrency } from '@/db/repositories/ledger-currency';
import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createHabitRepository, toAnchor, type CheckRow, type HabitRepository, type PotLink, type UsageCounts } from '@/db/repositories/habit-repository';
import { getSchemaVersion } from '@/db/migrate';
import { BETA_WINDOW_DAYS, untrackedShare, type UntrackedShare } from '@/domain/beta/report';
import { createRecurringRepository } from '@/db/repositories/recurring-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { createWalletRepository } from '@/db/repositories/wallet-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { fitsType, type Category } from '@/domain/category/category';
import { UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import { addDays, daysBetween, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { moneyOnHand, type MoneyOnHand } from '@/domain/habit/money-on-hand';
import {
  backdatedOffers,
  MONEY_PLACE_KINDS,
  MONEY_PLACE_NAME_MAX,
  needsRecheck,
  planSave,
  pocketCheckDue,
  pocketCheckInputSchema,
  type BackdatedOffer,
  type CheckResult,
  type CountedWeek,
  type MoneyPlace,
  type MoneyPlaceKind,
} from '@/domain/habit/pocket-check';
import {
  checkSplit,
  newPotInputSchema,
  POT_NAME_MAX,
  prefillSplit,
  splitInputSchema,
  splitPrompt,
  type Allocation,
  type Pot,
} from '@/domain/habit/pots';
import { FULL_HISTORY_DAYS, todayNumber, type BillDue, type PotState, type TodayNumber } from '@/domain/habit/today-number';
import { incomeCycle, type IncomeCycle } from '@/domain/income/income-cycle';
import { normalizeCategoryName } from '@/domain/category/category';
import { scheduleOf, usualAmount, USUAL_WINDOW } from '@/domain/recurring/bill';
import { dueDatesBetween, timesPerYear } from '@/domain/recurring/schedule';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import type { OpeningBalance } from '@/domain/settings/settings';
import type { NewTransaction } from '@/domain/transaction/transaction';
import { readWalletBalances } from '@/services/wallet-service';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { createDerivedCache, type DerivedCache } from './derived-cache';
import { readPlannedIncome } from './recurring-service';
import { createLoopService, type ExtraLoopCard } from './loop-service';
import type { Weekday } from '@/domain/dashboard/dashboard';

export type HabitErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  /** The ledger moved after the screen computed its figures; reload and try again. */
  | 'CHANGED_ELSEWHERE'
  /** The difference is large: the screen must ask the user to count again first. */
  | 'NEEDS_RECHECK'
  | 'CATEGORY_NOT_FOUND'
  /** The income was edited or deleted after the split screen opened. */
  | 'INCOME_CHANGED'
  | 'SUM_MISMATCH'
  | 'CANNOT_UNDO';

/** Messages are for diagnostics and never contain amounts or names. */
export class HabitError extends Error {
  readonly code: HabitErrorCode;

  constructor(code: HabitErrorCode) {
    super(`Habit action failed: ${code}`);
    this.name = 'HabitError';
    this.code = code;
  }
}

export interface HabitContext {
  readonly handSetIncomeDate: LocalDate | null;
  readonly openingBalance: OpeningBalance | null;
}

export type LoopCard =
  | {
      readonly kind: 'split';
      readonly incomeId: string;
      readonly amountMinor: number;
      readonly date: LocalDate;
      /** The income was edited after it was split: "Split again?" (SRS §23.5.3). */
      readonly stale: boolean;
    }
  | { readonly kind: 'pocket_check'; readonly lastCheckDate: LocalDate | null }
  /** An H2 or H3 card (SRS §23.6 priority after Pocket Check). */
  | { readonly kind: 'extra'; readonly card: ExtraLoopCard };

export interface HabitHome {
  readonly today: LocalDate;
  readonly todayNumber: TodayNumber;
  /** At most one loop card besides a bill's (SRS §23.6); the bill card wins on Home. */
  readonly card: LoopCard | null;
  /** A quiet "Plan this?" link for a smaller income (SRS §23.5.3). */
  readonly planLink: { readonly incomeId: string; readonly amountMinor: number } | null;
}

export interface PocketCheckStart {
  readonly checkId: string;
  readonly today: LocalDate;
  readonly places: readonly MoneyPlace[];
  readonly lastCheck: CheckRow | null;
  readonly lastCounts: ReadonlyMap<string, number>;
  /** Money on hand from the last count; null before the first count, which only sets the baseline. */
  readonly expectedMinor: number | null;
  readonly onHand: MoneyOnHand;
  /** What the records say is in each place now (D-262); a place not counted last time is left out. */
  readonly expectedByPlace: ReadonlyMap<string, number>;
  readonly weekSpendMinor: number;
  /** The user's most common everyday categories, for one-tap chips. */
  readonly chips: readonly Category[];
  readonly offers: readonly BackdatedOffer[];
}

export interface PocketCheckSaved {
  readonly status: 'saved' | 'already_saved';
  readonly result: CheckResult | null;
  readonly undoGroupId: string | null;
}

export interface SplitStart {
  readonly income: { readonly id: string; readonly amountMinor: number; readonly date: LocalDate };
  readonly pots: readonly Pot[];
  /** True when there are no pots yet: the screen names the starter pots, created only on confirm. */
  readonly starter: boolean;
  readonly billsDueMinor: number;
  readonly nextIncomeDate: LocalDate | null;
  readonly prefill: readonly Allocation[];
  readonly last: { readonly incomeMinor: number; readonly allocations: readonly Allocation[] } | null;
  /** This income was split before: the current split, shown as the starting point. */
  readonly existing: readonly Allocation[] | null;
}

export interface PotOverview {
  readonly pot: Pot;
  readonly plannedMinor: number;
  readonly actualMinor: number;
  readonly categoryIds: readonly string[];
  readonly billIds: readonly string[];
}

export interface PlanOverview {
  readonly today: LocalDate;
  readonly pots: readonly PotOverview[];
  readonly split: { readonly incomeId: string; readonly incomeDate: LocalDate; readonly incomeMinor: number; readonly stale: boolean } | null;
  readonly links: readonly PotLink[];
  readonly places: readonly MoneyPlace[];
  readonly lastCheck: CheckRow | null;
  readonly lent: readonly { readonly partyId: string; readonly name: string; readonly outstandingMinor: number }[];
  /** Due once a quarter while subscriptions are tracked (SRS §23.5.15). */
  readonly subscriptions: readonly { readonly billId: string; readonly name: string; readonly usualMinor: number; readonly yearlyMinor: number; readonly frequency: string }[];
  readonly subscriptionsCheckDue: boolean;
  readonly bills: readonly { readonly id: string; readonly name: string }[];
  readonly categories: readonly Category[];
}

export interface HabitService {
  home(
    context: HabitContext & {
      readonly pocketCheckDay: number;
      /** For the H2 and H3 cards; left out, only H1's cards are considered. */
      readonly loop?: { readonly weekStart: Weekday; readonly storyDay: number; readonly worthItCard: boolean };
    },
  ): Promise<HabitHome>;
  dismissCard(key: string): Promise<void>;
  pocketCheckStart(context: HabitContext): Promise<PocketCheckStart>;
  savePocketCheck(input: unknown): Promise<PocketCheckSaved>;
  applyOffer(offer: BackdatedOffer): Promise<{ readonly undoGroupId: string }>;
  dismissOffer(transactionId: string): Promise<void>;
  addPlace(input: { readonly id: string; readonly name: string; readonly kind: MoneyPlaceKind }): Promise<void>;
  renamePlace(id: string, name: string): Promise<void>;
  archivePlace(id: string): Promise<void>;
  splitStart(incomeId: string, context: HabitContext): Promise<SplitStart>;
  saveSplit(input: unknown): Promise<{ readonly undoGroupId: string }>;
  plan(context: HabitContext & { readonly subscriptionsCheckedOn: LocalDate | null }): Promise<PlanOverview>;
  addPot(input: unknown): Promise<void>;
  renamePot(id: string, name: string): Promise<void>;
  archivePot(id: string): Promise<void>;
  /** Links a category or a bill to a pot; a category or bill moves from any pot it was in. */
  linkToPot(potId: string, target: { readonly categoryId: string } | { readonly recurringId: string }): Promise<void>;
  unlink(linkId: string): Promise<void>;
  /** "Got it back": a repayment of money lent, dated today. */
  recordRepaid(partyId: string, amountMinor: number, newId: string, moneyPlaceId?: string | null): Promise<{ readonly undoGroupId: string }>;
  undo(groupId: string): Promise<void>;
  /** Counts for the beta report over the last three weeks; no amounts or names (docs/beta). */
  betaUsage(): Promise<{ readonly counts: UsageCounts; readonly schemaVersion: number; readonly share: UntrackedShare }>;
}

export interface HabitServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
  readonly cache?: DerivedCache;
}

const INCOME_LOOKBACK_DAYS = 730;
const SPLIT_CARD_DAYS = 7;
const SUBSCRIPTION_CHECK_DAYS = 90;
const CHIP_COUNT = 4;
const CHIP_WINDOW_DAYS = 60;
const FALLBACK_CHIPS = ['cat_food', 'cat_transportation', 'cat_groceries'];
const RECENT_WEEKS = 8;

function nameKey(name: string): string {
  return normalizeCategoryName(name).toLocaleLowerCase('en');
}

/** Today's number, the bills before the next income and everything else Aaj Koto? reads. */
async function readToday(db: SqlExecutor, today: LocalDate, context: HabitContext): Promise<{ number: TodayNumber; cycle: IncomeCycle; bills: BillDue[] }> {
  const habit = createHabitRepository(db);
  const recurring = createRecurringRepository(db);
  const events = await recurring.incomeEvents(addDays(today, -INCOME_LOOKBACK_DAYS), today);
  const cycle = incomeCycle(events, today, context.handSetIncomeDate, await readPlannedIncome(recurring, today));
  const onHand = await readOnHand(habit, today, context.openingBalance);
  const nextDate = cycle.kind === 'not_enough_data' ? null : cycle.nextDate;
  const links = await habit.listLinks();
  const bills = nextDate === null ? [] : await billsBefore(db, today, nextDate, links);
  const pots = await potStates(habit, today);

  // Today's counted spending: not essential, not a bill's Paid, not a count's entry, after the count.
  const anchor = onHand.kind === 'counted' ? onHand.anchor : null;
  const spentTodayMinor = (await habit.todayExpenses(today))
    .filter((row) => row.source !== 'recurring' && row.source !== 'reconcile' && row.spendClass !== 'essential')
    .filter((row) => anchor === null || anchor.asOfDate < today || row.createdAt > anchor.countedAt)
    .reduce((sum, row) => sum + row.amountMinor, 0);

  const first = await habit.firstEntryDate();
  const window = first === null ? 0 : Math.min(FULL_HISTORY_DAYS, daysBetween(first, today));
  const dailySpend: number[] = [];
  if (window > 0) {
    const from = addDays(today, -window);
    const totals = new Map((await habit.dailyEverydaySpend(from, addDays(today, -1))).map((row) => [row.date, row.totalMinor]));
    for (let day = 0; day < window; day += 1) dailySpend.push(totals.get(addDays(from, day)) ?? 0);
  }

  const income =
    cycle.kind === 'not_enough_data'
      ? ({ kind: 'not_enough_data' } as const)
      : { kind: cycle.kind, nextDate: cycle.nextDate, late: cycle.kind === 'hand_set' ? false : cycle.late };
  return {
    number: todayNumber({ currency: await readLedgerCurrency(db), today, onHand, firstEntryDate: first, income, pots, bills, spentTodayMinor, dailySpend }),
    cycle,
    bills,
  };
}

async function readOnHand(habit: HabitRepository, today: LocalDate, opening: OpeningBalance | null): Promise<MoneyOnHand> {
  const latest = await habit.latestCheck();
  const anchor = latest === null ? null : toAnchor(latest);
  const from = anchor?.asOfDate ?? opening?.date ?? null;
  const moves = from === null ? [] : await habit.moves(from, today);
  return moneyOnHand({ anchor, openingBalance: opening, moves, today });
}

/** Every tracked bill's due dates from today (and open overdue ones) up to the day before the next income. */
async function billsBefore(db: SqlExecutor, today: LocalDate, nextIncome: LocalDate, links: readonly PotLink[]): Promise<BillDue[]> {
  const recurring = createRecurringRepository(db);
  const potOf = new Map(links.filter((link) => link.recurringId !== null).map((link) => [link.recurringId as string, link.potId]));
  const open = await recurring.listOpen();
  const result: BillDue[] = [];
  const until = addDays(nextIncome, -1);
  for (const bill of await recurring.listBills()) {
    if (bill.endedAt !== null || bill.type !== 'expense') continue;
    const usual = usualAmount(bill, await recurring.paidAmounts(bill.id, USUAL_WINDOW)).amountMinor;
    const dates = new Set(open.filter((row) => row.recurringId === bill.id && row.dueDate <= until).map((row) => row.dueDate));
    const latest = await recurring.latestDueDate(bill.id);
    if (until >= today) {
      const after = latest !== null && latest >= today ? latest : addDays(today, -1);
      for (const date of dueDatesBetween(scheduleOf(bill), after, until)) dates.add(date);
    }
    for (const dueDate of [...dates].sort()) {
      result.push({ billId: bill.id, name: bill.name, dueDate, amountMinor: usual, potId: potOf.get(bill.id) ?? null });
    }
  }
  return result;
}

/** Each pot's plan for the current income cycle and what was spent against it. */
async function potStates(habit: HabitRepository, today: LocalDate): Promise<PotState[]> {
  const pots = await habit.listPots(false);
  if (pots.length === 0) return [];
  const split = await currentSplit(habit, today);
  const spending = split === null ? new Map<string, number>() : await habit.potSpending(split.incomeDate, today);
  return pots.map((pot) => ({
    potId: pot.id,
    name: pot.name,
    kind: pot.kind,
    allocatedMinor: split?.allocations.find((allocation) => allocation.potId === pot.id)?.amountMinor ?? 0,
    spentMinor: spending.get(pot.id) ?? 0,
  }));
}

/** The latest split, if it belongs to the latest income: a newer income starts a new cycle. */
async function currentSplit(habit: HabitRepository, today: LocalDate) {
  const split = await habit.latestSplit(today);
  if (split === null) return null;
  const incomes = await habit.incomesBetween(split.incomeDate, today);
  const newer = incomes.some((income) => income.date > split.incomeDate);
  return newer ? null : split;
}

export function createHabitService(deps: HabitServiceDeps): HabitService {
  const clock = deps.clock ?? systemClock;
  const cache = deps.cache ?? createDerivedCache(deps.db, clock);

  async function log(
    tx: SqlExecutor,
    entityType: Parameters<ReturnType<typeof createActionLogRepository>['insert']>[0]['entityType'],
    entityId: string,
    actionType: 'create' | 'update' | 'delete',
    previous: unknown,
    next: unknown,
    groupId: string,
    now: string,
  ): Promise<void> {
    await createActionLogRepository(tx).insert({ id: deps.newId(), entityType, entityId, actionType, previous, next, groupId }, now);
  }

  async function insertEntry(tx: SqlExecutor, entry: NewTransaction, checkId: string | null, groupId: string, now: string): Promise<void> {
    await createTransactionRepository(tx).insert(entry, now);
    if (checkId !== null) await createHabitRepository(tx).linkReconcile(entry.id, checkId, now);
    await log(tx, 'transaction', entry.id, 'create', null, entry, groupId, now);
  }

  async function partyFor(habit: HabitRepository, name: string, now: string): Promise<string> {
    const clean = normalizeCategoryName(name);
    const key = nameKey(clean);
    const found = await habit.findPartyByKey(key);
    if (found !== null) return found.id;
    const id = deps.newId();
    await habit.insertParty({ id, name: clean, nameKey: key }, now);
    return id;
  }

  return {
    async home(context) {
      const now = clock();
      const today = toLocalDate(now);
      const key = `habit.today.v1.${context.handSetIncomeDate ?? 'none'}.${context.openingBalance === null ? 'none' : `${context.openingBalance.date}:${context.openingBalance.amountMinor}`}`;
      const number = await cache.get(key, async () => (await readToday(deps.db, today, context)).number);

      const habit = createHabitRepository(deps.db);
      // Beton Din 60: a recent income not split yet, or a split made out of date by an edit.
      let card: LoopCard | null = null;
      let planLink: HabitHome['planLink'] = null;
      const recent = await habit.incomesBetween(addDays(today, -SPLIT_CARD_DAYS + 1), today);
      const earlier = await habit.incomesBetween(addDays(today, -INCOME_LOOKBACK_DAYS), addDays(today, -SPLIT_CARD_DAYS));
      const split = await currentSplit(habit, today);
      const keys = recent.map((income) => `split:${income.id}`);
      if (split !== null) keys.push(`split-stale:${split.incomeTransactionId}:${split.currentIncomeMinor}`);
      keys.push(`pocket_check:${today}`);
      const dismissed = await habit.dismissedOn(keys);
      for (const income of [...recent].reverse()) {
        if (dismissed.has(`split:${income.id}`)) continue;
        if ((await habit.allocationsOf(income.id)).length > 0) continue;
        const before = [...earlier, ...recent].filter((other) => other.date < income.date || (other.date === income.date && other.createdAt < income.createdAt));
        if (splitPrompt(income.amountMinor, before.map((other) => other.amountMinor)) === 'screen') {
          card = { kind: 'split', incomeId: income.id, amountMinor: income.amountMinor, date: income.date, stale: false };
        } else if (planLink === null) {
          planLink = { incomeId: income.id, amountMinor: income.amountMinor };
        }
        if (card !== null) break;
      }
      if (
        card === null &&
        split !== null &&
        split.currentIncomeMinor !== split.splitIncomeMinor &&
        !dismissed.has(`split-stale:${split.incomeTransactionId}:${split.currentIncomeMinor}`)
      ) {
        card = { kind: 'split', incomeId: split.incomeTransactionId, amountMinor: split.currentIncomeMinor, date: split.incomeDate, stale: true };
      }
      if (card === null) {
        const last = await habit.latestCheck();
        const due = pocketCheckDue({
          today,
          hour: now.getHours(),
          checkDay: context.pocketCheckDay,
          lastCheckDate: last?.asOfDate ?? null,
          dismissedToday: dismissed.get(`pocket_check:${today}`) === today,
        });
        if (due) card = { kind: 'pocket_check', lastCheckDate: last?.asOfDate ?? null };
      }
      if (card === null && context.loop !== undefined) {
        const states = await potStates(habit, today);
        const extra = await createLoopService({ db: deps.db, newId: deps.newId, clock, cache }).nextCard({
          ...context.loop,
          dailyMinor: number.kind === 'ready' && number.allowanceMinor > 0 ? number.allowanceMinor : null,
          pots: states.map((state) => ({ potId: state.potId, name: state.name, kind: state.kind, amountMinor: state.allocatedMinor })),
        });
        if (extra !== null) card = { kind: 'extra', card: extra };
      }
      return { today, todayNumber: number, card, planLink };
    },

    async dismissCard(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 120 || !/^(split|split-stale|pocket_check|backdated):/.test(key)) {
        throw new HabitError('INVALID_INPUT');
      }
      const now = clock();
      await createHabitRepository(deps.db).dismissCard(key, toLocalDate(now), toUtcTimestamp(now));
    },

    async pocketCheckStart(context) {
      const today = toLocalDate(clock());
      const habit = createHabitRepository(deps.db);
      const places = await habit.listPlaces(false);
      const lastCheck = await habit.latestCheck();
      const lastCounts = new Map(lastCheck === null ? [] : (await habit.snapshotsOf(lastCheck.id)).map((row) => [row.placeId, row.amountMinor]));
      const onHand = await readOnHand(habit, today, context.openingBalance);
      const { balances } = await readWalletBalances(deps.db, places, today);
      const weekSpendMinor = await habit.spendBetween(addDays(today, -6), today);

      const categories = createCategoryRepository(deps.db);
      const active: Category[] = (await categories.listManaged()).filter(
        (category) => !category.hidden && fitsType(category.type, 'expense') && category.spendClass !== 'essential',
      );
      const usage = await categories.usage('expense', addDays(today, -CHIP_WINDOW_DAYS), today);
      const ranked = [...usage].sort((a, b) => b.uses - a.uses).map((row) => row.categoryId);
      const chipIds = [...ranked, ...FALLBACK_CHIPS].filter((id, index, all) => all.indexOf(id) === index);
      const chips = chipIds.flatMap((id) => active.filter((category) => category.id === id)).slice(0, CHIP_COUNT);

      return {
        checkId: deps.newId(),
        today,
        places,
        lastCheck,
        lastCounts,
        expectedMinor: onHand.kind === 'counted' ? onHand.amountMinor : null,
        onHand,
        expectedByPlace: new Map([...balances].flatMap(([placeId, balance]) => (balance.kind === 'counted' ? [[placeId, balance.balanceMinor] as const] : []))),
        weekSpendMinor,
        chips,
        offers: await listOffers(habit),
      };
    },

    async savePocketCheck(input) {
      const parsed = pocketCheckInputSchema.safeParse(input);
      if (!parsed.success) throw new HabitError('INVALID_INPUT');
      const data = parsed.data;
      const at = clock();
      const now = toUtcTimestamp(at);
      const today = toLocalDate(at);
      return deps.db.transaction(async (tx): Promise<PocketCheckSaved> => {
        const habit = createHabitRepository(tx);
        if ((await habit.findCheck(data.checkId)) !== null) return { status: 'already_saved', result: null, undoGroupId: null };
        const known = new Set((await habit.listPlaces(false)).map((place) => place.id));
        if (data.counts.some((count) => !known.has(count.placeId))) throw new HabitError('NOT_FOUND');

        const latest = await habit.latestCheck();
        const onHand = latest === null ? null : await readOnHand(habit, today, null);
        const expected = onHand !== null && onHand.kind === 'counted' ? onHand.amountMinor : null;
        if (expected !== data.expectedMinor) throw new HabitError('CHANGED_ELSEWHERE');
        const planned = planSave(data, expected);
        if (!planned.ok) throw new HabitError('INVALID_INPUT');
        const { plan } = planned;
        const difference = plan.result.kind === 'untracked' ? plan.result.gapMinor : plan.result.kind === 'extra' ? plan.result.extraMinor : 0;
        if (difference > 0 && !data.confirmedRecheck && needsRecheck(difference, await habit.spendBetween(addDays(today, -6), today), await readLedgerCurrency(tx))) {
          throw new HabitError('NEEDS_RECHECK');
        }

        const groupId = deps.newId();
        const total = data.counts.reduce((sum, count) => sum + count.amountMinor, 0);
        await habit.insertCheck({ id: data.checkId, asOfDate: today, countedAt: now, totalMinor: total, expectedMinor: expected }, now);
        await log(tx, 'pocket_check', data.checkId, 'create', null, { id: data.checkId }, groupId, now);
        for (const count of data.counts) {
          await habit.insertSnapshot({ id: deps.newId(), checkId: data.checkId, placeId: count.placeId, amountMinor: count.amountMinor }, now);
        }

        const categories = createCategoryRepository(tx);
        for (const part of plan.parts) {
          if (part.kind === 'lent') {
            const partyId = await partyFor(habit, part.partyName, now);
            const id = deps.newId();
            await habit.insertIou({ id, partyId, kind: 'lent', amountMinor: part.amountMinor, date: today, checkId: data.checkId }, now);
            await log(tx, 'iou_entry', id, 'create', null, { id }, groupId, now);
            continue;
          }
          const categoryId = part.kind === 'untracked' ? UNTRACKED_CATEGORY_ID : part.categoryId;
          if (part.kind === 'category') {
            const category = await categories.findActiveById(categoryId);
            if (category === null || categoryId === UNTRACKED_CATEGORY_ID || !fitsType(category.type, 'expense')) {
              throw new HabitError('CATEGORY_NOT_FOUND');
            }
          }
          await insertEntry(
            tx,
            {
              id: deps.newId(),
              type: 'expense',
              amountMinor: part.amountMinor,
              categoryId,
              merchant: null,
              description: null,
              notes: null,
              transactionDate: today,
              source: 'reconcile',
              receiptId: null,
            },
            data.checkId,
            groupId,
            now,
          );
        }
        if (plan.incomeMinor !== null) {
          await insertEntry(
            tx,
            {
              id: deps.newId(),
              type: 'income',
              amountMinor: plan.incomeMinor,
              categoryId: 'cat_other',
              merchant: null,
              description: null,
              notes: null,
              transactionDate: today,
              source: 'reconcile',
              receiptId: null,
            },
            data.checkId,
            groupId,
            now,
          );
        }
        return { status: 'saved', result: plan.result, undoGroupId: groupId };
      });
    },

    async applyOffer(offer) {
      const now = toUtcTimestamp(clock());
      const today = toLocalDate(clock());
      return deps.db.transaction(async (tx) => {
        const habit = createHabitRepository(tx);
        const current = (await listOffers(habit)).find(
          (candidate) => candidate.transactionId === offer.transactionId && candidate.untrackedTransactionId === offer.untrackedTransactionId,
        );
        if (current === undefined || current.reduceByMinor !== offer.reduceByMinor) throw new HabitError('CHANGED_ELSEWHERE');
        const transactions = createTransactionRepository(tx);
        const entry = await transactions.findSnapshot(current.untrackedTransactionId);
        if (entry === null || entry.deletedAt !== null) throw new HabitError('CHANGED_ELSEWHERE');
        const groupId = deps.newId();
        if (current.reduceByMinor >= entry.amountMinor) {
          await transactions.setDeleted(entry.id, now, now);
          await log(tx, 'transaction', entry.id, 'delete', entry, { ...entry, updatedAt: now, deletedAt: now }, groupId, now);
        } else {
          const amountMinor = entry.amountMinor - current.reduceByMinor;
          await habit.setTransactionAmount(entry.id, amountMinor, now);
          await log(tx, 'transaction', entry.id, 'update', entry, { ...entry, amountMinor, updatedAt: now }, groupId, now);
        }
        await habit.dismissCard(`backdated:${current.transactionId}`, today, now);
        return { undoGroupId: groupId };
      });
    },

    async dismissOffer(transactionId) {
      if (typeof transactionId !== 'string' || transactionId.length === 0 || transactionId.length > 64) throw new HabitError('INVALID_INPUT');
      const now = clock();
      await createHabitRepository(deps.db).dismissCard(`backdated:${transactionId}`, toLocalDate(now), toUtcTimestamp(now));
    },

    async addPlace(input) {
      const name = typeof input.name === 'string' ? normalizeCategoryName(input.name) : '';
      if (name.length === 0 || name.length > MONEY_PLACE_NAME_MAX || !MONEY_PLACE_KINDS.includes(input.kind) || input.id.length === 0) {
        throw new HabitError('INVALID_INPUT');
      }
      await createHabitRepository(deps.db).insertPlace({ id: input.id, name, kind: input.kind }, toUtcTimestamp(clock()));
    },

    async renamePlace(id, name) {
      const clean = normalizeCategoryName(name);
      if (clean.length === 0 || clean.length > MONEY_PLACE_NAME_MAX) throw new HabitError('INVALID_INPUT');
      await createHabitRepository(deps.db).renamePlace(id, clean, toUtcTimestamp(clock()));
    },

    async archivePlace(id) {
      const now = toUtcTimestamp(clock());
      await createHabitRepository(deps.db).setPlaceArchived(id, now, now);
    },

    async splitStart(incomeId, context) {
      const today = toLocalDate(clock());
      const habit = createHabitRepository(deps.db);
      const income = await habit.findIncome(incomeId);
      if (income === null) throw new HabitError('NOT_FOUND');
      const pots = await habit.listPots(false);
      const { cycle } = await readToday(deps.db, today, context);
      const nextIncomeDate = cycle.kind === 'not_enough_data' ? null : cycle.nextDate;
      const links = await habit.listLinks();
      const potKinds = new Map(pots.map((pot) => [pot.id, pot.kind]));
      const bills = nextIncomeDate === null ? [] : await billsBefore(deps.db, today, nextIncomeDate, links);
      // The bills pot takes the bills linked to it and the bills linked to no other pot.
      const billsDueMinor = bills
        .filter((bill) => bill.potId === null || potKinds.get(bill.potId) === 'bills' || !potKinds.has(bill.potId))
        .reduce((sum, bill) => sum + bill.amountMinor, 0);

      const existingRows = await habit.allocationsOf(incomeId);
      const previous = await habit.latestSplit(addDays(income.date, -1));
      const last = previous === null ? null : { incomeMinor: previous.splitIncomeMinor, allocations: previous.allocations };
      const starter = pots.length === 0;
      const shown: Pot[] = starter
        ? (['bills', 'family', 'personal'] as const).map((kind, index) => ({ id: deps.newId(), name: '', kind, sortOrder: index, archivedAt: null }))
        : pots;
      return {
        income: { id: income.id, amountMinor: income.amountMinor, date: income.date },
        pots: shown,
        starter,
        billsDueMinor: Math.min(billsDueMinor, MAX_AMOUNT_MINOR),
        nextIncomeDate,
        prefill: prefillSplit({ incomeMinor: income.amountMinor, pots: shown, billsDueMinor, last }),
        last,
        existing: existingRows.length === 0 ? null : existingRows.map((row) => ({ potId: row.potId, amountMinor: row.amountMinor })),
      };
    },

    async saveSplit(input) {
      const record = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
      const newPotsParsed = newPotInputSchema.array().max(6).safeParse(record.newPots ?? []);
      const parsed = splitInputSchema.safeParse({
        incomeTransactionId: record.incomeTransactionId,
        incomeAmountMinor: record.incomeAmountMinor,
        allocations: record.allocations,
      });
      if (!parsed.success || !newPotsParsed.success) throw new HabitError('INVALID_INPUT');
      const split = parsed.data;
      const check = checkSplit(split);
      if (check === 'SUM_MISMATCH') throw new HabitError('SUM_MISMATCH');
      if (check !== 'ok') throw new HabitError('INVALID_INPUT');
      const now = toUtcTimestamp(clock());
      const today = toLocalDate(clock());
      return deps.db.transaction(async (tx) => {
        const habit = createHabitRepository(tx);
        const income = await habit.findIncome(split.incomeTransactionId);
        if (income === null || income.amountMinor !== split.incomeAmountMinor) throw new HabitError('INCOME_CHANGED');
        const groupId = deps.newId();
        for (const pot of newPotsParsed.data) {
          if (await habit.insertPot({ id: pot.id, name: pot.name, kind: pot.kind }, now)) {
            await log(tx, 'pot', pot.id, 'create', null, pot, groupId, now);
          }
        }
        const live = new Set((await habit.listPots(false)).map((pot) => pot.id));
        if (split.allocations.some((allocation) => !live.has(allocation.potId))) throw new HabitError('NOT_FOUND');

        for (const old of await habit.allocationsOf(income.id)) {
          await habit.deleteAllocation(old.id);
          await log(tx, 'pot_allocation', old.id, 'delete', { ...old, incomeId: income.id }, null, groupId, now);
        }
        for (const allocation of split.allocations) {
          const row = { id: deps.newId(), potId: allocation.potId, incomeId: income.id, amountMinor: allocation.amountMinor, incomeAmountMinor: income.amountMinor };
          await habit.insertAllocation(row, now);
          await log(tx, 'pot_allocation', row.id, 'create', null, row, groupId, now);
        }
        await habit.dismissCard(`split:${income.id}`, today, now);
        return { undoGroupId: groupId };
      });
    },

    async plan(context) {
      const today = toLocalDate(clock());
      const habit = createHabitRepository(deps.db);
      const pots = await habit.listPots(false);
      const links = await habit.listLinks();
      const states = await potStates(habit, today);
      const split = await currentSplit(habit, today);
      const recurring = createRecurringRepository(deps.db);
      const bills = (await recurring.listBills()).filter((bill) => bill.endedAt === null && bill.type === 'expense');
      const subscriptions = [];
      for (const bill of bills) {
        const usual = usualAmount(bill, await recurring.paidAmounts(bill.id, USUAL_WINDOW)).amountMinor;
        subscriptions.push({
          billId: bill.id,
          name: bill.name,
          usualMinor: usual,
          yearlyMinor: Math.min(MAX_AMOUNT_MINOR, usual * timesPerYear(bill.frequency, bill.intervalDays)),
          frequency: bill.frequency,
        });
      }
      const checked = context.subscriptionsCheckedOn;
      const lent = await outstandingLent(deps.db);
      return {
        today,
        pots: pots.map((pot) => {
          const state = states.find((item) => item.potId === pot.id);
          return {
            pot,
            plannedMinor: state?.allocatedMinor ?? 0,
            actualMinor: state?.spentMinor ?? 0,
            categoryIds: links.filter((link) => link.potId === pot.id && link.categoryId !== null).map((link) => link.categoryId as string),
            billIds: links.filter((link) => link.potId === pot.id && link.recurringId !== null).map((link) => link.recurringId as string),
          };
        }),
        split:
          split === null
            ? null
            : { incomeId: split.incomeTransactionId, incomeDate: split.incomeDate, incomeMinor: split.currentIncomeMinor, stale: split.currentIncomeMinor !== split.splitIncomeMinor },
        links,
        places: await habit.listPlaces(false),
        lastCheck: await habit.latestCheck(),
        lent,
        subscriptions,
        subscriptionsCheckDue: subscriptions.length > 0 && (checked === null || daysBetween(checked, today) >= SUBSCRIPTION_CHECK_DAYS),
        bills: bills.map((bill) => ({ id: bill.id, name: bill.name })),
        categories: (await createCategoryRepository(deps.db).listActive()).filter((category) => fitsType(category.type, 'expense')),
      };
    },

    async addPot(input) {
      const parsed = newPotInputSchema.safeParse(input);
      if (!parsed.success) throw new HabitError('INVALID_INPUT');
      const now = toUtcTimestamp(clock());
      const habit = createHabitRepository(deps.db);
      if (parsed.data.kind === 'personal' && (await habit.listPots(false)).some((pot) => pot.kind === 'personal')) throw new HabitError('INVALID_INPUT');
      await habit.insertPot(parsed.data, now);
    },

    async renamePot(id, name) {
      const clean = normalizeCategoryName(name);
      if (clean.length === 0 || clean.length > POT_NAME_MAX) throw new HabitError('INVALID_INPUT');
      await createHabitRepository(deps.db).renamePot(id, clean, toUtcTimestamp(clock()));
    },

    async archivePot(id) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const habit = createHabitRepository(tx);
        // An archived pot keeps its history; its links are released so they can go to another pot.
        for (const link of (await habit.listLinks()).filter((item) => item.potId === id)) await habit.deleteLink(link.id);
        await habit.setPotArchived(id, now, now);
      });
    },

    async linkToPot(potId, target) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const habit = createHabitRepository(tx);
        if (!(await habit.listPots(false)).some((pot) => pot.id === potId)) throw new HabitError('NOT_FOUND');
        const categoryId = 'categoryId' in target ? target.categoryId : null;
        const recurringId = 'recurringId' in target ? target.recurringId : null;
        for (const link of await habit.listLinks()) {
          if ((categoryId !== null && link.categoryId === categoryId) || (recurringId !== null && link.recurringId === recurringId)) {
            await habit.deleteLink(link.id);
          }
        }
        await habit.insertLink({ id: deps.newId(), potId, categoryId, recurringId }, now);
      });
    },

    async unlink(linkId) {
      await createHabitRepository(deps.db).deleteLink(linkId);
    },

    async recordRepaid(partyId, amountMinor, newId, moneyPlaceId = null) {
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > MAX_AMOUNT_MINOR || newId.length === 0) {
        throw new HabitError('INVALID_INPUT');
      }
      const now = toUtcTimestamp(clock());
      const today = toLocalDate(clock());
      return deps.db.transaction(async (tx) => {
        const habit = createHabitRepository(tx);
        const groupId = deps.newId();
        if ((await habit.findIou(newId)) !== null) return { undoGroupId: groupId };
        if (moneyPlaceId !== null && !(await createWalletRepository(tx).isActive(moneyPlaceId))) throw new HabitError('NOT_FOUND');
        await habit.insertIou({ id: newId, partyId, kind: 'repaid_to_me', amountMinor, date: today, checkId: null, moneyPlaceId }, now);
        await log(tx, 'iou_entry', newId, 'create', null, { id: newId }, groupId, now);
        return { undoGroupId: groupId };
      });
    },

    async betaUsage() {
      const today = toLocalDate(clock());
      const counts = await createHabitRepository(deps.db).usageCounts(addDays(today, -BETA_WINDOW_DAYS + 1), today);
      return { counts, schemaVersion: await getSchemaVersion(deps.db), share: untrackedShare(counts.reconcileMinor, counts.expenseMinor) };
    },

    async undo(groupId) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const logs = createActionLogRepository(tx);
        if (!(await logs.isGroupUndoable(groupId))) throw new HabitError('CANNOT_UNDO');
        const habit = createHabitRepository(tx);
        const transactions = createTransactionRepository(tx);
        for (const entry of [...(await logs.listGroup(groupId))].reverse()) {
          switch (entry.entityType) {
            case 'pocket_check':
              await habit.setCheckDeleted(entry.entityId, now, now);
              break;
            case 'iou_entry':
              await habit.setIouDeleted(entry.entityId, now, now);
              break;
            case 'pot':
              await habit.setPotArchived(entry.entityId, now, now);
              break;
            case 'pot_allocation': {
              if (entry.actionType === 'create') {
                await habit.deleteAllocation(entry.entityId);
              } else {
                const before = allocationSnapshot(entry.previous);
                if (before === null) throw new HabitError('CANNOT_UNDO');
                await habit.insertAllocation(before, now);
              }
              break;
            }
            case 'transaction': {
              const current = await transactions.findSnapshot(entry.entityId);
              if (current === null) throw new HabitError('CANNOT_UNDO');
              if (entry.actionType === 'create') {
                if (current.deletedAt !== null) throw new HabitError('CANNOT_UNDO');
                await transactions.setDeleted(entry.entityId, now, now);
              } else {
                const before = amountSnapshot(entry.previous);
                const after = amountSnapshot(entry.next);
                if (before === null || after === null || current.updatedAt !== after.updatedAt) throw new HabitError('CANNOT_UNDO');
                if (entry.actionType === 'delete') await transactions.setDeleted(entry.entityId, null, now);
                else await habit.setTransactionAmount(entry.entityId, before.amountMinor, now);
              }
              break;
            }
            default:
              throw new HabitError('CANNOT_UNDO');
          }
        }
        await logs.markGroupUndone(groupId, now);
      });
    },
  };
}

function allocationSnapshot(value: unknown): { id: string; potId: string; incomeId: string; amountMinor: number; incomeAmountMinor: number } | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const { id, potId, incomeId, amountMinor, incomeAmountMinor } = record;
  if (typeof id !== 'string' || typeof potId !== 'string' || typeof incomeId !== 'string') return null;
  if (!Number.isSafeInteger(amountMinor) || !Number.isSafeInteger(incomeAmountMinor)) return null;
  return { id, potId, incomeId, amountMinor: amountMinor as number, incomeAmountMinor: incomeAmountMinor as number };
}

function amountSnapshot(value: unknown): { amountMinor: number; updatedAt: string } | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (!Number.isSafeInteger(record.amountMinor) || typeof record.updatedAt !== 'string') return null;
  return { amountMinor: record.amountMinor as number, updatedAt: record.updatedAt };
}

/** Offers for entries dated inside an already counted week (SRS §23.3). */
async function listOffers(habit: HabitRepository): Promise<BackdatedOffer[]> {
  const checks = await habit.recentChecks(RECENT_WEEKS + 1);
  if (checks.length === 0) return [];
  const weeks: CountedWeek[] = [];
  for (const [index, check] of checks.slice(0, RECENT_WEEKS).entries()) {
    weeks.push({
      checkId: check.id,
      asOfDate: check.asOfDate,
      countedAt: check.countedAt,
      fromDate: checks[index + 1]?.asOfDate ?? null,
      untracked: await habit.untrackedEntryOf(check.id),
    });
  }
  const withUntracked = weeks.filter((week) => week.untracked !== null);
  if (withUntracked.length === 0) return [];
  const since = withUntracked.map((week) => week.countedAt).sort()[0] as string;
  const until = withUntracked.map((week) => week.asOfDate).sort().reverse()[0] as string;
  const later = await habit.laterExpenses(since, until);
  const dismissed = await habit.dismissedOn(later.map((row) => `backdated:${row.id}`));
  return backdatedOffers(
    withUntracked,
    later.map((row) => ({ ...row, dismissed: dismissed.has(`backdated:${row.id}`) })),
  );
}

/** Money lent and not yet repaid, per person: lent − repaid to me. */
async function outstandingLent(db: SqlExecutor): Promise<{ partyId: string; name: string; outstandingMinor: number }[]> {
  return (await createHabitRepository(db).lentByParty()).filter((row) => row.outstandingMinor > 0);
}
