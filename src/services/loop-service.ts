import { readLedgerCurrency } from '@/db/repositories/ledger-currency';
import { createActionLogRepository, type ActionEntityType } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createHabitRepository } from '@/db/repositories/habit-repository';
import { createLoopRepository, type LoopRepository } from '@/db/repositories/loop-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { createWalletRepository } from '@/db/repositories/wallet-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { normalizeCategoryName } from '@/domain/category/category';
import type { Weekday } from '@/domain/dashboard/dashboard';
import { addDays, dayOfWeek, daysBetween, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { deleteProblem,
  bakiCard,
  balances,
  BAKI_CARD_SNOOZE_DAYS,
  newIouInputSchema,
  partyBalance,
  repaymentProblem,
  totals,
  type BakiTotals,
  type IouRecord,
  type PartyBalance,
} from '@/domain/habit/baki';
import {
  coverageSignal,
  HOW_WEEKS,
  planningSignal,
  preparednessSignal,
  runwaySignal,
  worthSignal,
  type Signal,
} from '@/domain/habit/how-am-i-doing';
import {
  BUNDLED_OCCASIONS,
  cardDue,
  COST_BASELINE_DAYS,
  costWindow,
  fundInputSchema,
  lastYearCost,
  nextOccurrence,
  occasionInputSchema,
  previousOccurrence,
  weeklyAmount,
  weeksLeft,
  type BundledOccasion,
  type LastYearCost,
  type Occasion,
} from '@/domain/habit/occasions';
import { endsOn, newRuleInputSchema, ruleProgress, suggestedWeeklyCap, type HabitRule, type RuleProgress } from '@/domain/habit/rules';
import { pickStory, scoreFacts, NOVELTY_WEEKS, type ScoredFact, type StoryFact } from '@/domain/habit/weekly-story';
import { dueWish, equivalents, newWishInputSchema, type PotCompare, type Wish, type WishEquivalent } from '@/domain/habit/wishes';
import { pickWorthIt, worthSummaries, type CategoryWorth, type WorthCandidate } from '@/domain/habit/worth-it';
import { weekStartOf } from '@/domain/insights/spending-memory';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { createDerivedCache, type DerivedCache } from './derived-cache';
import { createInsightService, type InsightService } from './insight-service';

/**
 * The habit loop's phases H3 and H2 (SRS §23.5, M7 then M6): Baki Khata, the 48-Ghonta List,
 * Worth it?, occasion funds, family and giving pots, Nijer Niyom, the weekly story and How am I
 * doing. Every figure is computed by reviewed code from confirmed records; nothing is saved without
 * the user's tap, and dismissing a card writes no ledger data (AGENTS.md invariant 11). Every model
 * call of SRS §23.4 runs its rules path here until a model provider exists (D-139).
 */
export type LoopErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  /** A repayment with nothing open on that side, or above what is open. */
  | 'NOTHING_OPEN'
  | 'MORE_THAN_OPEN'
  /** Essentials are never offered for a rule (SRS §23.2 rule 6). */
  | 'ESSENTIAL'
  /** One active rule at a time. */
  | 'RULE_ACTIVE'
  /** A Baki Khata record that cannot be deleted by itself. */
  | 'FROM_ENTRY'
  | 'HAS_REPAYMENTS'
  | 'CANNOT_UNDO';

/** Messages are for diagnostics and never contain amounts or names. */
export class LoopError extends Error {
  readonly code: LoopErrorCode;

  constructor(code: LoopErrorCode) {
    super(`Habit action failed: ${code}`);
    this.name = 'LoopError';
    this.code = code;
  }
}

export interface BakiOverview {
  readonly today: LocalDate;
  readonly balances: readonly PartyBalance[];
  readonly totals: BakiTotals;
}

export interface PartyView {
  readonly today: LocalDate;
  readonly balance: PartyBalance;
  readonly records: readonly IouRecord[];
}

export interface WishView {
  readonly today: LocalDate;
  readonly waiting: readonly Wish[];
  readonly done: readonly Wish[];
}

export interface WorthItem {
  readonly id: string;
  readonly amountMinor: number;
  readonly categoryId: string | null;
  readonly merchant: string | null;
  readonly description: string | null;
}

export interface OccasionView {
  readonly occasion: Occasion;
  readonly next: LocalDate | null;
  readonly fund: { readonly potId: string; readonly targetMinor: number | null; readonly date: LocalDate | null; readonly weeklyMinor: number | null } | null;
}

export interface FundStart {
  readonly occasion: Occasion;
  readonly next: LocalDate;
  readonly weeks: number;
  readonly last: LocalDate | null;
  /** Null with under a year of history: the user types a target (SRS §23.5.4). */
  readonly cost: LastYearCost | null;
}

export interface RuleView {
  readonly today: LocalDate;
  readonly rule: HabitRule | null;
  readonly progress: RuleProgress | null;
}

export interface RuleSuggestion {
  readonly categoryId: string;
  readonly capMinor: number;
  readonly usualWeekMinor: number;
}

export type StoryView =
  | {
      readonly status: 'ready';
      readonly weekFrom: LocalDate;
      readonly facts: readonly ScoredFact[];
      /** Rules the user can pick for next week, from the actionable facts (SRS §23.5.9). */
      readonly suggestions: readonly RuleSuggestion[];
      readonly ruleChosen: boolean;
    }
  | { readonly status: 'not_enough'; readonly weekFrom: LocalDate; readonly found: number };

export interface HowView {
  readonly today: LocalDate;
  readonly coverage: Signal;
  readonly planning: Signal;
  readonly preparedness: Signal;
  readonly worth: Signal;
  readonly runway: Signal;
  readonly worthByCategory: readonly CategoryWorth[];
}

/** The loop cards of H2 and H3, after a bill, the split and Pocket Check (SRS §23.6). */
export type ExtraLoopCard =
  | { readonly kind: 'story'; readonly weekFrom: LocalDate }
  | { readonly kind: 'occasion'; readonly occasionId: string; readonly bundledKey: BundledOccasion | null; readonly name: string | null; readonly date: LocalDate; readonly weeks: number }
  | { readonly kind: 'worth_it'; readonly date: LocalDate; readonly items: readonly WorthItem[] }
  | { readonly kind: 'wish'; readonly wish: Wish; readonly equivalents: readonly WishEquivalent[] }
  | { readonly kind: 'family_pot'; readonly potId: string; readonly potName: string; readonly potKind: 'family' | 'giving'; readonly plannedMinor: number; readonly month: string; readonly matchDate: LocalDate | null }
  | { readonly kind: 'baki'; readonly partyId: string; readonly name: string; readonly openMinor: number; readonly ageDays: number }
  | { readonly kind: 'rule_end'; readonly ruleId: string; readonly keptDays: number; readonly days: number };

export interface CardContext {
  readonly weekStart: Weekday;
  readonly storyDay: number;
  readonly worthItCard: boolean;
  /** Today's allowance, for a wish's "days of Aaj Koto"; null when there is none. */
  readonly dailyMinor: number | null;
  /** Each pot's plan this cycle, for a wish and for the family and giving card. */
  readonly pots: readonly (PotCompare & { readonly potId: string })[];
}

export interface LoopService {
  // Baki Khata
  baki(): Promise<BakiOverview>;
  party(partyId: string): Promise<PartyView>;
  recordIou(input: unknown): Promise<{ readonly undoGroupId: string }>;
  /**
   * Deletes one record, with Undo. Refused for a shop-credit purchase, which goes with its entry
   * (`FROM_ENTRY`), and for an amount that repayments already cover (`HAS_REPAYMENTS`): what was
   * left of them would quietly settle the next loan.
   */
  deleteIou(id: string): Promise<{ readonly undoGroupId: string }>;
  setPartyKind(partyId: string, kind: 'person' | 'shop'): Promise<void>;

  // 48-Ghonta List
  wishes(): Promise<WishView>;
  addWish(input: unknown): Promise<void>;
  /** "Not now" or "Remove": the card never comes back for this wish. */
  answerWish(id: string, answer: 'not_now' | 'remove' | 'keep'): Promise<void>;
  /** "Bought it", once the entry it opened was saved. */
  markWishBought(id: string, transactionId: string): Promise<void>;

  // Worth it?
  tag(transactionId: string, worthIt: boolean): Promise<void>;
  untag(transactionId: string): Promise<void>;

  // Occasions
  occasions(): Promise<{ readonly today: LocalDate; readonly list: readonly OccasionView[] }>;
  setBundledEnabled(key: BundledOccasion, enabled: boolean): Promise<void>;
  setOccasionEnabled(id: string, enabled: boolean): Promise<void>;
  setOccasionDate(id: string, date: LocalDate | null): Promise<void>;
  addOccasion(input: unknown): Promise<void>;
  removeOccasion(id: string): Promise<void>;
  fundStart(occasionId: string): Promise<FundStart>;
  /** One tap creates a pot of kind `occasion` with a target and date; Beton Din 60 then includes it. */
  createFund(input: unknown, potName: string): Promise<{ readonly undoGroupId: string }>;
  /** A target for any pot (a Zakat target on a giving pot), or null to clear it. */
  setPotTarget(potId: string, targetMinor: number | null, date: LocalDate | null): Promise<void>;

  // Family and giving pots
  familySent(potId: string, month: string): Promise<void>;

  // Nijer Niyom
  rule(): Promise<RuleView>;
  startRule(input: unknown, options?: { readonly replace?: boolean; readonly weekFrom?: LocalDate }): Promise<void>;
  endRule(choice: 'keep' | 'drop'): Promise<void>;
  ruleSuggestion(categoryId: string): Promise<RuleSuggestion | null>;

  // Weekly story
  story(weekStart: Weekday): Promise<StoryView>;
  /** Records that this week's story was read: the facts shown, keys only. */
  storyShown(weekFrom: LocalDate, factKeys: readonly string[]): Promise<void>;

  // How am I doing
  how(): Promise<HowView>;

  /** The next H2 or H3 card for Home, if any (SRS §23.6). */
  nextCard(context: CardContext): Promise<ExtraLoopCard | null>;
  dismissCard(key: string): Promise<void>;
  undo(groupId: string): Promise<void>;
}

export interface LoopServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
  readonly cache?: DerivedCache;
  readonly insights?: InsightService;
}

const STORY_FROM_HOUR = 14;
const RULE_USUAL_WEEKS = 8;
const FAMILY_MATCH_PERCENT = 50;

function nameKey(name: string): string {
  return normalizeCategoryName(name).toLocaleLowerCase('en');
}

function monthOf(date: LocalDate): string {
  return date.slice(0, 7);
}

export function createLoopService(deps: LoopServiceDeps): LoopService {
  const clock = deps.clock ?? systemClock;
  const cache = deps.cache ?? createDerivedCache(deps.db, clock);
  const insights = deps.insights ?? createInsightService(deps.db, deps.newId, clock, cache);

  function today(): LocalDate {
    return toLocalDate(clock());
  }

  async function log(tx: SqlExecutor, entityType: ActionEntityType, entityId: string, actionType: 'create' | 'update' | 'delete', previous: unknown, next: unknown, groupId: string, now: string) {
    await createActionLogRepository(tx).insert({ id: deps.newId(), entityType, entityId, actionType, previous, next, groupId }, now);
  }

  async function allBalances(repo: LoopRepository, day: LocalDate): Promise<PartyBalance[]> {
    const [parties, records] = await Promise.all([repo.listParties(), repo.listIous(null)]);
    return balances(parties, records, day);
  }

  async function suggestionFor(repo: LoopRepository, categoryId: string, day: LocalDate): Promise<RuleSuggestion | null> {
    const categories = createCategoryRepository(deps.db);
    if ((await categories.findActiveById(categoryId)) === null || (await categories.spendClassOf(categoryId)) === 'essential') return null;
    const total = await repo.categoryTotal(categoryId, addDays(day, -7 * RULE_USUAL_WEEKS), addDays(day, -1));
    const usualWeekMinor = Math.floor(total / RULE_USUAL_WEEKS);
    const capMinor = suggestedWeeklyCap(usualWeekMinor, await readLedgerCurrency(deps.db));
    return capMinor === null ? null : { categoryId, capMinor, usualWeekMinor };
  }

  async function computeStory(weekStart: Weekday, day: LocalDate): Promise<StoryView> {
    const repo = createLoopRepository(deps.db);
    const weekFrom = weekStartOf(day, weekStart);
    const view = await insights.load(weekStart);
    const facts: StoryFact[] = [];
    for (const traced of view.insights) {
      const insight = traced.item;
      if (insight.type === 'weekly_spending') {
        facts.push({ type: 'week_total', direction: insight.direction, currentMinor: insight.currentMinor, baselineMinor: insight.baselineMinor, changePercent: insight.changePercent });
      } else if (insight.type === 'category_up') {
        facts.push({ type: 'category_up', categoryId: insight.categoryId, currentMinor: insight.currentMinor, baselineMinor: insight.baselineMinor, changePercent: insight.changePercent });
      } else {
        facts.push({ type: 'unusual', transactionId: insight.transactionId, categoryId: insight.categoryId, amountMinor: insight.amountMinor, medianMinor: insight.medianMinor });
      }
    }
    // Idea 7 (D-111): the one group sentence of the ideas engine.
    const pace = view.ideas.find((idea) => idea.item.type === 'pace');
    if (pace !== undefined && pace.item.type === 'pace') {
      facts.push({ type: 'group_pace', groupId: pace.item.groupId, currentMinor: pace.item.currentMinor, usualMinor: pace.item.usualMinor });
    }
    if (view.memory.patterns.status === 'ready') {
      const top = view.memory.patterns.topCategories[0];
      if (top !== undefined) facts.push({ type: 'top_category', categoryId: top.categoryId, count: top.count });
    }
    const worth = worthSummaries(await repo.tagsBetween(addDays(day, -7 * HOW_WEEKS), day))[0];
    if (worth !== undefined) facts.push({ type: 'worth_it', categoryId: worth.categoryId, worth: worth.worth, total: worth.total });
    const counts = await repo.weekCounts(weekFrom, day);
    if (counts.checks > 0) facts.push({ type: 'counted', checks: counts.checks });
    if (counts.billsPaid > 0) facts.push({ type: 'bills_paid', count: counts.billsPaid });
    const rule = (await repo.latestRules(1))[0];
    if (rule !== undefined && rule.endsOn >= addDays(weekFrom, -7)) {
      const progress = ruleProgress(rule, await repo.ruleSpends(rule), day);
      if (progress.daysSoFar >= 3) facts.push({ type: 'rule_held', keptDays: progress.keptDays, days: progress.daysSoFar });
    }

    const recent = new Set(await repo.recentStoryKeys(weekFrom, NOVELTY_WEEKS));
    // The card orderer's model path is not built yet (D-139): its rules path is the score order.
    const story = pickStory(scoreFacts(facts, recent), null);
    if (story.status !== 'ready') return { status: 'not_enough', weekFrom, found: story.found };
    const suggestions: RuleSuggestion[] = [];
    for (const fact of story.facts) {
      if (!fact.actionable || fact.fact.type !== 'category_up') continue;
      const suggestion = await suggestionFor(repo, fact.fact.categoryId, day);
      if (suggestion !== null) suggestions.push(suggestion);
    }
    const logged = await repo.storyFor(weekFrom);
    return { status: 'ready', weekFrom, facts: story.facts, suggestions, ruleChosen: logged?.ruleId != null };
  }

  function storyOf(weekStart: Weekday): Promise<StoryView> {
    const day = today();
    return cache.get(`habit.story.v1.${weekStart}.${weekStartOf(day, weekStart)}`, () => computeStory(weekStart, day));
  }

  return {
    async baki() {
      const day = today();
      const list = await allBalances(createLoopRepository(deps.db), day);
      return { today: day, balances: list, totals: totals(list) };
    },

    async party(partyId) {
      const day = today();
      const repo = createLoopRepository(deps.db);
      const party = await repo.findParty(partyId);
      if (party === null) throw new LoopError('NOT_FOUND');
      const records = await repo.listIous(partyId);
      return { today: day, balance: partyBalance(party, records, day), records };
    },

    async recordIou(input) {
      const parsed = newIouInputSchema.safeParse(input);
      if (!parsed.success) throw new LoopError('INVALID_INPUT');
      const data = parsed.data;
      if (data.date > today()) throw new LoopError('INVALID_INPUT');
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const habit = createHabitRepository(tx);
        const repo = createLoopRepository(tx);
        if (data.moneyPlaceId !== null && !(await createWalletRepository(tx).isActive(data.moneyPlaceId))) throw new LoopError('NOT_FOUND');
        const groupId = deps.newId();
        if ((await habit.findIou(data.id)) !== null) return { undoGroupId: groupId };
        let partyId = data.partyId;
        if (partyId !== null) {
          if ((await repo.findParty(partyId)) === null) throw new LoopError('NOT_FOUND');
        } else {
          const name = normalizeCategoryName(data.partyName ?? '');
          if (name.length === 0) throw new LoopError('INVALID_INPUT');
          const found = await habit.findPartyByKey(nameKey(name));
          partyId = found?.id ?? deps.newId();
          if (found === null) await habit.insertParty({ id: partyId, name, nameKey: nameKey(name), kind: data.partyKind }, now);
        }
        const party = await repo.findParty(partyId);
        if (party === null) throw new LoopError('NOT_FOUND');
        const balance = partyBalance(party, await repo.listIous(partyId), data.date);
        const problem = repaymentProblem(data.kind, data.amountMinor, balance);
        if (problem !== null) throw new LoopError(problem);
        await habit.insertIou({ id: data.id, partyId, kind: data.kind, amountMinor: data.amountMinor, date: data.date, checkId: null, note: data.note, moneyPlaceId: data.moneyPlaceId }, now);
        await log(tx, 'iou_entry', data.id, 'create', null, { id: data.id }, groupId, now);
        return { undoGroupId: groupId };
      });
    },

    async deleteIou(id) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const repo = createLoopRepository(tx);
        const records = await repo.listIous(null);
        const record = records.find((row) => row.id === id);
        if (record === undefined) throw new LoopError('NOT_FOUND');
        const problem = deleteProblem(record, records.filter((row) => row.partyId === record.partyId));
        if (problem !== null) throw new LoopError(problem);
        const groupId = deps.newId();
        await createHabitRepository(tx).setIouDeleted(id, now, now);
        await log(tx, 'iou_entry', id, 'delete', { id }, null, groupId, now);
        return { undoGroupId: groupId };
      });
    },

    async setPartyKind(partyId, kind) {
      await createLoopRepository(deps.db).setPartyKind(partyId, kind, toUtcTimestamp(clock()));
    },

    async wishes() {
      const repo = createLoopRepository(deps.db);
      const [waiting, done] = await Promise.all([repo.listWishes(['waiting']), repo.listWishes(['bought', 'not_now'])]);
      return { today: today(), waiting, done: done.slice(0, 20) };
    },

    async addWish(input) {
      const parsed = newWishInputSchema.safeParse(input);
      if (!parsed.success) throw new LoopError('INVALID_INPUT');
      await createLoopRepository(deps.db).insertWish({ ...parsed.data, addedOn: today() }, toUtcTimestamp(clock()));
    },

    async answerWish(id, answer) {
      const repo = createLoopRepository(deps.db);
      const wish = await repo.findWish(id);
      if (wish === null) throw new LoopError('NOT_FOUND');
      const day = today();
      const now = toUtcTimestamp(clock());
      if (answer === 'keep') await repo.setWishState(id, 'waiting', day, null, now);
      else await repo.setWishState(id, answer === 'remove' ? 'removed' : 'not_now', day, null, now);
    },

    async markWishBought(id, transactionId) {
      await deps.db.transaction(async (tx) => {
        const repo = createLoopRepository(tx);
        const wish = await repo.findWish(id);
        if (wish === null) throw new LoopError('NOT_FOUND');
        const entry = await createTransactionRepository(tx).findSnapshot(transactionId);
        if (entry === null || entry.deletedAt !== null) throw new LoopError('NOT_FOUND');
        await repo.setWishState(id, 'bought', toLocalDate(clock()), transactionId, toUtcTimestamp(clock()));
      });
    },

    async tag(transactionId, worthIt) {
      await deps.db.transaction(async (tx) => {
        const entry = await createTransactionRepository(tx).findSnapshot(transactionId);
        if (entry === null || entry.deletedAt !== null || entry.type !== 'expense') throw new LoopError('NOT_FOUND');
        await createLoopRepository(tx).setTag(transactionId, worthIt, toUtcTimestamp(clock()));
      });
    },

    async untag(transactionId) {
      await createLoopRepository(deps.db).deleteTag(transactionId);
    },

    async occasions() {
      const day = today();
      const repo = createLoopRepository(deps.db);
      const stored = await repo.listOccasions();
      const targets = await repo.potTargets();
      const currency = await readLedgerCurrency(deps.db);
      const list: OccasionView[] = [];
      for (const key of BUNDLED_OCCASIONS) {
        const row = stored.find((occasion) => occasion.bundledKey === key);
        list.push(view(row ?? { id: `bundled:${key}`, bundledKey: key, name: null, enabled: false, dateOverride: null, repeatsYearly: true, potId: null }));
      }
      for (const occasion of stored.filter((item) => item.bundledKey === null)) list.push(view(occasion));
      return { today: day, list };

      function view(occasion: Occasion): OccasionView {
        const next = nextOccurrence(occasion, day);
        const target = occasion.potId === null ? undefined : targets.get(occasion.potId);
        const fund =
          occasion.potId === null || target === undefined
            ? null
            : {
                potId: occasion.potId,
                targetMinor: target.targetMinor,
                date: target.targetDate,
                weeklyMinor: target.targetMinor !== null && target.targetDate !== null && target.targetDate >= day ? weeklyAmount(target.targetMinor, day, target.targetDate, currency) : null,
              };
        return { occasion, next, fund };
      }
    },

    async setBundledEnabled(key, enabled) {
      if (!BUNDLED_OCCASIONS.includes(key)) throw new LoopError('INVALID_INPUT');
      await createLoopRepository(deps.db).upsertBundled({ id: deps.newId(), key, enabled }, toUtcTimestamp(clock()));
    },

    async setOccasionEnabled(id, enabled) {
      await createLoopRepository(deps.db).updateOccasion(id, { enabled }, toUtcTimestamp(clock()));
    },

    async setOccasionDate(id, date) {
      const repo = createLoopRepository(deps.db);
      const occasion = await repo.findOccasion(id);
      if (occasion === null) throw new LoopError('NOT_FOUND');
      if (date === null && occasion.bundledKey === null) throw new LoopError('INVALID_INPUT');
      await repo.updateOccasion(id, { dateOverride: date }, toUtcTimestamp(clock()));
    },

    async addOccasion(input) {
      const parsed = occasionInputSchema.safeParse(input);
      if (!parsed.success) throw new LoopError('INVALID_INPUT');
      await createLoopRepository(deps.db).insertOccasion(parsed.data, toUtcTimestamp(clock()));
    },

    async removeOccasion(id) {
      await createLoopRepository(deps.db).deleteOccasion(id, toUtcTimestamp(clock()));
    },

    async fundStart(occasionId) {
      const day = today();
      const repo = createLoopRepository(deps.db);
      const occasion = await repo.findOccasion(occasionId);
      if (occasion === null) throw new LoopError('NOT_FOUND');
      const next = nextOccurrence(occasion, day);
      if (next === null) throw new LoopError('NOT_FOUND');
      const last = previousOccurrence(occasion, next);
      let cost: LastYearCost | null = null;
      if (last !== null) {
        const window = costWindow(last);
        const first = await createHabitRepository(deps.db).firstEntryDate();
        const baselineFrom = addDays(window.from, -COST_BASELINE_DAYS);
        if (first !== null && first <= baselineFrom) {
          const baseline = await repo.expensesIn(baselineFrom, addDays(window.from, -1));
          const total = baseline.reduce((sum, entry) => sum + entry.amountMinor, 0);
          cost = lastYearCost(last, await repo.expensesIn(window.from, window.to), total, COST_BASELINE_DAYS);
        }
      }
      return { occasion, next, weeks: weeksLeft(day, next), last, cost };
    },

    async createFund(input, potName) {
      const parsed = fundInputSchema.safeParse(input);
      const name = normalizeCategoryName(potName);
      if (!parsed.success || name.length === 0 || name.length > 40) throw new LoopError('INVALID_INPUT');
      const data = parsed.data;
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const repo = createLoopRepository(tx);
        const occasion = await repo.findOccasion(data.occasionId);
        if (occasion === null) throw new LoopError('NOT_FOUND');
        const groupId = deps.newId();
        const habit = createHabitRepository(tx);
        if (await habit.insertPot({ id: data.potId, name, kind: 'occasion' }, now)) {
          await log(tx, 'pot', data.potId, 'create', null, { id: data.potId }, groupId, now);
        }
        await repo.setPotTarget(data.potId, data.targetMinor, data.date, now);
        await repo.updateOccasion(occasion.id, { potId: data.potId, enabled: true }, now);
        return { undoGroupId: groupId };
      });
    },

    async setPotTarget(potId, targetMinor, date) {
      if (targetMinor !== null && (!Number.isSafeInteger(targetMinor) || targetMinor <= 0 || targetMinor > MAX_AMOUNT_MINOR)) throw new LoopError('INVALID_INPUT');
      await createLoopRepository(deps.db).setPotTarget(potId, targetMinor, date, toUtcTimestamp(clock()));
    },

    async familySent(potId, month) {
      if (!/^\d{4}-\d{2}$/.test(month)) throw new LoopError('INVALID_INPUT');
      const now = clock();
      await createHabitRepository(deps.db).dismissCard(`pot_sent:${potId}:${month}`, toLocalDate(now), toUtcTimestamp(now));
    },

    async rule() {
      const day = today();
      const repo = createLoopRepository(deps.db);
      const rule = await repo.activeRule();
      if (rule === null) return { today: day, rule: null, progress: null };
      return { today: day, rule, progress: ruleProgress(rule, await repo.ruleSpends(rule), day) };
    },

    async startRule(input, options) {
      const parsed = newRuleInputSchema.safeParse(input);
      if (!parsed.success) throw new LoopError('INVALID_INPUT');
      const data = parsed.data;
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const repo = createLoopRepository(tx);
        if (data.categoryId !== null) {
          const categories = createCategoryRepository(tx);
          if ((await categories.findActiveById(data.categoryId)) === null) throw new LoopError('NOT_FOUND');
          if ((await categories.spendClassOf(data.categoryId)) === 'essential') throw new LoopError('ESSENTIAL');
        }
        const active = await repo.activeRule();
        if (active !== null) {
          if (options?.replace !== true) throw new LoopError('RULE_ACTIVE');
          await repo.setRuleStatus(active.id, 'changed', now);
        }
        const merchant = data.merchant === null || data.merchant.length === 0 ? null : data.merchant;
        await repo.insertRule(
          {
            id: data.id,
            ruleType: data.ruleType,
            categoryId: data.categoryId,
            merchant,
            merchantKey: merchant === null ? null : toMerchantKey(merchant),
            capMinor: data.capMinor,
            startsOn: data.startsOn,
            endsOn: endsOn(data.startsOn),
            status: 'active',
            previousId: active?.id ?? null,
          },
          now,
        );
        if (options?.weekFrom !== undefined) await repo.setStoryRule(options.weekFrom, data.id, now);
      });
    },

    async endRule(choice) {
      const day = today();
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const repo = createLoopRepository(tx);
        const active = await repo.activeRule();
        if (active === null) throw new LoopError('NOT_FOUND');
        await repo.setRuleStatus(active.id, choice === 'keep' ? 'kept' : 'dropped', now);
        if (choice === 'keep') {
          await repo.insertRule({ ...active, id: deps.newId(), startsOn: day, endsOn: endsOn(day), status: 'active', previousId: active.id }, now);
        }
      });
    },

    async ruleSuggestion(categoryId) {
      return suggestionFor(createLoopRepository(deps.db), categoryId, today());
    },

    story: storyOf,

    async storyShown(weekFrom, factKeys) {
      if (factKeys.length > 10 || factKeys.some((key) => !/^[a-z_]+(:[\w-]{1,64})?$/.test(key))) throw new LoopError('INVALID_INPUT');
      await createLoopRepository(deps.db).insertStory({ id: deps.newId(), weekFrom, factKeys }, toUtcTimestamp(clock()));
    },

    async how() {
      const day = today();
      const repo = createLoopRepository(deps.db);
      const habit = createHabitRepository(deps.db);
      const coverage = coverageSignal(await repo.checkGaps(HOW_WEEKS));
      const incomes = await repo.incomeSplits(addDays(day, -200));
      const planning = planningSignal(incomes);

      const funds: { date: LocalDate; targetMinor: number; plannedByThenMinor: number }[] = [];
      for (const [potId, target] of await repo.potTargets()) {
        if (target.targetMinor === null || target.targetDate === null) continue;
        funds.push({ date: target.targetDate, targetMinor: target.targetMinor, plannedByThenMinor: await repo.allocatedToPot(potId, addDays(target.targetDate, -28)) });
      }
      const preparedness = preparednessSignal(funds, day);

      const tags = await repo.tagsBetween(addDays(day, -7 * HOW_WEEKS), day);
      const weeks = new Map<LocalDate, { worth: number; total: number }>();
      for (const tag of tags) {
        const from = addDays(tag.date, -dayOfWeek(tag.date));
        const entry = weeks.get(from) ?? { worth: 0, total: 0 };
        weeks.set(from, { worth: entry.worth + (tag.worthIt ? 1 : 0), total: entry.total + 1 });
      }
      const worth = worthSignal([...weeks.entries()].map(([from, value]) => ({ from, ...value })));

      // Runway: the §6.1 balance from the first entry, day by day, at its lowest in each cycle.
      const first = await habit.firstEntryDate();
      let runway: Signal = { status: 'not_enough_data' };
      const incomeDates = [...new Set(incomes.map((income) => income.date))].sort();
      if (first !== null && incomeDates.length >= 2) {
        const from = incomeDates[0] as LocalDate;
        const daily = await repo.dailyNet(first, day);
        const balances = new Map<LocalDate, number>();
        const spend = new Map<LocalDate, number>();
        let running = 0;
        const byDate = new Map(daily.map((row) => [row.date, row]));
        for (let cursor = first; cursor <= day; cursor = addDays(cursor, 1)) {
          const row = byDate.get(cursor);
          running += (row?.incomeMinor ?? 0) - (row?.expenseMinor ?? 0);
          balances.set(cursor, running);
          spend.set(cursor, row?.expenseMinor ?? 0);
        }
        const cycles = incomeDates
          .filter((date) => date >= from)
          .map((date, index, all) => ({ from: date, to: all[index + 1] === undefined ? day : addDays(all[index + 1] as LocalDate, -1) }))
          .filter((cycle) => cycle.to >= cycle.from);
        runway = runwaySignal(cycles, balances, spend);
      }
      return { today: day, coverage, planning, preparedness, worth, runway, worthByCategory: worthSummaries(tags.map((tag) => ({ categoryId: tag.categoryId, worthIt: tag.worthIt }))) };
    },

    async nextCard(context) {
      const now = clock();
      const day = toLocalDate(now);
      const repo = createLoopRepository(deps.db);
      const habit = createHabitRepository(deps.db);
      const weekFrom = weekStartOf(day, context.weekStart);
      const yesterday = addDays(day, -1);
      const month = monthOf(day);
      const familyPots = context.pots.filter((pot) => (pot.kind === 'family' || pot.kind === 'giving') && pot.amountMinor > 0);
      const occasionRows = (await repo.listOccasions()).filter((occasion) => occasion.enabled);
      const targets = await repo.potTargets();
      const parties = await allBalances(repo, day);
      const keys = [
        `story:${weekFrom}`,
        `worth:${yesterday}`,
        ...occasionRows.map((occasion) => `occasion:${occasion.id}`),
        ...familyPots.map((pot) => `pot_sent:${pot.potId}:${month}`),
        ...familyPots.map((pot) => `pot_later:${pot.potId}`),
        ...parties.map((balance) => `baki:${balance.party.id}`),
        'rule_end',
      ];
      const dismissed = await habit.dismissedOn(keys);
      const dismissedToday = (key: string) => dismissed.get(key) === day;

      // 1. The weekly story, on its day from the afternoon, once a week.
      if (dayOfWeek(day) === context.storyDay && now.getHours() >= STORY_FROM_HOUR && !dismissed.has(`story:${weekFrom}`)) {
        const logged = await repo.storyFor(weekFrom);
        if (logged === null) {
          const story = await storyOf(context.weekStart);
          if (story.status === 'ready') return { kind: 'story', weekFrom };
        }
      }

      // 2. An occasion fund, from 12 weeks before.
      for (const occasion of occasionRows) {
        if (dismissedToday(`occasion:${occasion.id}`)) continue;
        const next = nextOccurrence(occasion, day);
        const fundDate = occasion.potId === null ? null : (targets.get(occasion.potId)?.targetDate ?? null);
        if (next !== null && cardDue(next, day, fundDate)) {
          return { kind: 'occasion', occasionId: occasion.id, bundledKey: occasion.bundledKey, name: occasion.name, date: next, weeks: weeksLeft(day, next) };
        }
      }

      // 3. Worth it? on yesterday's purchases.
      if (context.worthItCard && !dismissed.has(`worth:${yesterday}`)) {
        const picked = pickWorthIt(await repo.worthCandidates(yesterday));
        if (picked.length > 0) {
          const items: WorthItem[] = [];
          const transactions = createTransactionRepository(deps.db);
          for (const candidate of picked) {
            const entry = await transactions.findSnapshot(candidate.id);
            if (entry !== null) items.push({ id: candidate.id, amountMinor: candidate.amountMinor, categoryId: candidate.categoryId, merchant: entry.merchant, description: entry.description });
          }
          if (items.length > 0) return { kind: 'worth_it', date: yesterday, items };
        }
      }

      // 4. A rule whose week is over: keep it, change it or drop it.
      const active = await repo.activeRule();
      if (active !== null && day > active.endsOn && !dismissedToday('rule_end')) {
        const progress = ruleProgress(active, await repo.ruleSpends(active), day);
        return { kind: 'rule_end', ruleId: active.id, keptDays: progress.keptDays, days: progress.daysSoFar };
      }

      // 5. A wish whose two days are up.
      const wish = dueWish(await repo.listWishes(['waiting']), day);
      if (wish !== null) return { kind: 'wish', wish, equivalents: equivalents(wish.amountMinor, context.dailyMinor, context.pots) };

      // 6. "Barite ৳5,000: pathano hoyeche?" once a month for a family or giving pot with a plan.
      for (const pot of familyPots) {
        if (dismissed.has(`pot_sent:${pot.potId}:${month}`) || dismissedToday(`pot_later:${pot.potId}`)) continue;
        const match = await familyMatch(deps.db, pot.potId, pot.amountMinor, `${month}-01`, day);
        return { kind: 'family_pot', potId: pot.potId, potName: pot.name, potKind: pot.kind === 'giving' ? 'giving' : 'family', plannedMinor: pot.amountMinor, month, matchDate: match };
      }

      // 7. Money lent and still open after four weeks: a quiet line, no urgency.
      const snoozed = new Set(
        [...dismissed.entries()].filter(([key, on]) => key.startsWith('baki:') && daysBetween(on, day) < BAKI_CARD_SNOOZE_DAYS).map(([key]) => key.slice(5)),
      );
      const owed = bakiCard(parties, snoozed);
      if (owed !== null) return { kind: 'baki', partyId: owed.party.id, name: owed.party.name, openMinor: owed.owesMe.openMinor, ageDays: owed.owesMe.ageDays };
      return null;
    },

    async dismissCard(key) {
      if (typeof key !== 'string' || key.length > 120 || !/^(story|worth|occasion|pot_later|baki|rule_end)(:[\w:.-]{1,100})?$/.test(key)) throw new LoopError('INVALID_INPUT');
      const now = clock();
      await createHabitRepository(deps.db).dismissCard(key, toLocalDate(now), toUtcTimestamp(now));
    },

    async undo(groupId) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const logs = createActionLogRepository(tx);
        if (!(await logs.isGroupUndoable(groupId))) throw new LoopError('CANNOT_UNDO');
        const habit = createHabitRepository(tx);
        const repo = createLoopRepository(tx);
        for (const entry of [...(await logs.listGroup(groupId))].reverse()) {
          if (entry.entityType === 'iou_entry' && entry.actionType === 'create') {
            await habit.setIouDeleted(entry.entityId, now, now);
          } else if (entry.entityType === 'iou_entry' && entry.actionType === 'delete') {
            await habit.setIouDeleted(entry.entityId, null, now);
          } else if (entry.entityType === 'pot' && entry.actionType === 'create') {
            for (const occasion of (await repo.listOccasions()).filter((item) => item.potId === entry.entityId)) {
              await repo.updateOccasion(occasion.id, { potId: null }, now);
            }
            await habit.setPotArchived(entry.entityId, now, now);
          } else {
            throw new LoopError('CANNOT_UNDO');
          }
        }
        await logs.markGroupUndone(groupId, now);
      });
    },
  };
}

/** A family or giving entry this month: in a category linked to the pot, at least half the plan. */
async function familyMatch(db: SqlExecutor, potId: string, plannedMinor: number, from: LocalDate, to: LocalDate): Promise<LocalDate | null> {
  const links = (await createHabitRepository(db).listLinks()).filter((link) => link.potId === potId && link.categoryId !== null);
  if (links.length === 0) return null;
  const repo = createLoopRepository(db);
  const entries = await repo.expensesIn(from, to);
  const ids = new Set(links.map((link) => link.categoryId));
  const match = entries.filter((entry) => ids.has(entry.categoryId) && entry.amountMinor * 100 >= plannedMinor * FAMILY_MATCH_PERCENT).sort((a, b) => b.date.localeCompare(a.date))[0];
  return match?.date ?? null;
}

export type { WorthCandidate };
