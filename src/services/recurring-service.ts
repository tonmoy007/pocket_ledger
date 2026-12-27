import { createActionLogRepository } from '@/db/repositories/action-log-repository';
import { createCategoryRepository } from '@/db/repositories/category-repository';
import { createRecurringRepository, type PaymentRecord, type RecurringRepository } from '@/db/repositories/recurring-repository';
import { createHabitRepository } from '@/db/repositories/habit-repository';
import { createTransactionRepository } from '@/db/repositories/transaction-repository';
import { createWalletRepository } from '@/db/repositories/wallet-repository';
import type { SqlExecutor } from '@/db/sql-executor';
import { fitsType, type Category } from '@/domain/category/category';
import { addDays, daysBetween, toLocalDate, type LocalDate } from '@/domain/date/local-date';
import { incomeCycle, type IncomeCycle } from '@/domain/income/income-cycle';
import { plannedIncome, type PlannedIncome } from '@/domain/income/planned-income';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import {
  billEditInputSchema,
  dueStage,
  findLikelyPayment,
  MATCH_WINDOW_DAYS,
  newBillInputSchema,
  planOccurrences,
  showsCard,
  USUAL_WINDOW,
  usualAmount,
  type Bill,
  type DueStage,
  type Occurrence,
  type OccurrenceState,
  type UsualAmount,
} from '@/domain/recurring/bill';
import { detectBillCandidates, DETECTION_METHOD_VERSION, type BillCandidate } from '@/domain/recurring/detection';
import { timesPerYear } from '@/domain/recurring/schedule';
import type { NewTransaction, TransactionType } from '@/domain/transaction/transaction';
import { systemClock, toUtcTimestamp, type Clock } from '@/utils/clock';

import { createDerivedCache, type DerivedCache } from './derived-cache';

export type RecurringErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  /** The bill changed after the screen read it. */
  | 'CHANGED_ELSEWHERE'
  | 'CATEGORY_NOT_FOUND'
  /** The due date is no longer open: it was paid, skipped or lapsed meanwhile. */
  | 'NOT_OPEN'
  /** The entry offered for linking is gone or already pays another due date. */
  | 'NOT_LINKABLE'
  /** Something happened after the action, so undoing it would lose that change. */
  | 'CANNOT_UNDO';

/** Messages are for diagnostics and never contain amounts or names. */
export class RecurringError extends Error {
  readonly code: RecurringErrorCode;
  readonly fields: readonly string[];

  constructor(code: RecurringErrorCode, fields: readonly string[] = []) {
    super(`Recurring action failed: ${code}`);
    this.name = 'RecurringError';
    this.code = code;
    this.fields = fields;
  }
}

/** An open due date, ready for a card. */
export interface DueBill {
  readonly occurrenceId: string;
  readonly bill: Bill;
  readonly dueDate: LocalDate;
  readonly stage: DueStage;
  /** Days from today to the due date; negative when overdue. */
  readonly daysFromToday: number;
  readonly usual: UsualAmount;
  /** An entry that already looks like this payment: the card asks before linking it. */
  readonly likelyPayment: { readonly transactionId: string; readonly date: LocalDate; readonly amountMinor: number } | null;
  /** True from the lead time before the due date to three days after it. */
  readonly showCard: boolean;
  /** Made when the card is built, so a second tap on Paid writes nothing. */
  readonly payTransactionId: string;
}

export interface TrackedBill {
  readonly bill: Bill;
  readonly usual: UsualAmount;
  /** The open due date, or the next one to come. */
  readonly nextDueDate: LocalDate;
  readonly openOccurrenceId: string | null;
  /** Usual amount times the times it is due a year. */
  readonly yearlyMinor: number;
}

export interface BillsOverview {
  readonly today: LocalDate;
  /** Open due dates, oldest first. */
  readonly due: readonly DueBill[];
  /** Tracked bills and repeating income by next due date. Check `bill.type`. */
  readonly tracked: readonly TrackedBill[];
  readonly ended: readonly Bill[];
  /** Suggestions from the history; nothing is tracked until the user confirms (SRS §12). */
  readonly candidates: readonly BillCandidate[];
  readonly income: IncomeCycle;
}

export interface BillDetail {
  readonly tracked: TrackedBill;
  readonly history: readonly PaymentRecord[];
}

export interface PaidResult {
  readonly status: 'paid' | 'already_paid';
  readonly transactionId: string;
  /** Pass to `undo`. Null when nothing was written. */
  readonly undoGroupId: string | null;
  /** The wallet it was recorded from; null when none is set. */
  readonly moneyPlaceName: string | null;
}

export interface RecurringService {
  /** Writes due dates up to today plus each bill's lead time, then reads everything the screens show. */
  overview(handSetIncomeDate: LocalDate | null): Promise<BillsOverview>;
  detail(billId: string): Promise<BillDetail>;
  /** Creates a bill (typed by the user, or a confirmed suggestion). Idempotent on the id. */
  addBill(input: unknown): Promise<{ readonly status: 'saved' | 'already_saved'; readonly billId: string }>;
  updateBill(input: unknown): Promise<{ readonly status: 'updated' | 'unchanged' }>;
  /** Stops tracking; history stays. The app cannot cancel anything and says so. */
  endBill(billId: string): Promise<void>;
  resumeBill(billId: string): Promise<void>;
  /**
   * Paid (or Received, for repeating income): records the entry dated today with the usual amount (or `amountMinor`), category and
   * payee, `source = recurring`, and marks the due date paid, in one transaction. The tap is the
   * user's confirmation.
   */
  markPaid(input: { readonly occurrenceId: string; readonly transactionId: string; readonly amountMinor?: number; readonly moneyPlaceId?: string | null }): Promise<PaidResult>;
  /** "Looks paid on the 4th?" Yes: links that entry to the due date. Never called without the tap. */
  linkPayment(occurrenceId: string, transactionId: string): Promise<{ readonly undoGroupId: string }>;
  /** Not this time: the due date is skipped and no entry is made. */
  skip(occurrenceId: string): Promise<{ readonly undoGroupId: string }>;
  /** Undoes a Paid, a link or a skip as a whole, while nothing happened to its rows since (D-48). */
  undo(groupId: string): Promise<void>;
  /** Hides a suggestion for good. Changes no ledger data. */
  dismissCandidate(key: string): Promise<void>;
  /** Live categories a bill, or repeating income, can use, in the user's order. */
  categoriesFor(type: TransactionType): Promise<Category[]>;
}

export interface RecurringServiceDeps {
  readonly db: SqlExecutor;
  readonly newId: () => string;
  readonly clock?: Clock;
  /** For tests; by default the shared `derived_cache`. */
  readonly cache?: DerivedCache;
}

/** About thirteen months: enough to see a yearly bill twice. */
const DETECTION_LOOKBACK_DAYS = 400;
const INCOME_LOOKBACK_DAYS = 730;
export const DISMISS_PREFIX = 'recurring:';

interface OccurrenceSnapshot {
  readonly id: string;
  readonly state: OccurrenceState;
  readonly transactionId: string | null;
}

function occurrenceSnapshot(value: unknown): OccurrenceSnapshot | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const states: readonly unknown[] = ['open', 'paid', 'skipped', 'lapsed'];
  if (typeof record.id !== 'string' || !states.includes(record.state)) return null;
  if (record.transactionId !== null && typeof record.transactionId !== 'string') return null;
  return { id: record.id, state: record.state as OccurrenceState, transactionId: record.transactionId as string | null };
}

/** Writes the due dates every tracked bill needs today. Call inside a transaction. */
export async function writeDueDates(repo: RecurringRepository, newId: () => string, today: LocalDate, now: string): Promise<void> {
  for (const bill of await repo.listBills()) {
    if (bill.endedAt !== null) continue;
    const latest = await repo.latestDueDate(bill.id);
    const openPast = (await repo.openOccurrencesOf(bill.id)).filter((row) => row.dueDate <= today);
    const plan = planOccurrences(bill, { latestDueDate: latest, openPast }, today);
    for (const row of plan.create) await repo.insertOccurrence({ id: newId(), recurringId: bill.id, ...row }, now);
    for (const id of plan.lapse) await repo.transition(id, 'open', 'lapsed', null, now);
    await repo.setNextDueDate(bill.id, plan.nextDueDate);
  }
}

/**
 * Reopens the due date an entry paid, when that entry is deleted (SRS §23.5.15). Logged in the
 * delete's group. Call inside the delete's transaction.
 */
export async function reopenForDeletedEntry(tx: SqlExecutor, transactionId: string, groupId: string, logId: string, now: string): Promise<void> {
  const repo = createRecurringRepository(tx);
  const occurrence = await repo.findOccurrenceByTransaction(transactionId);
  if (occurrence === null || occurrence.state !== 'paid') return;
  await repo.transition(occurrence.id, 'paid', 'open', null, now);
  await createActionLogRepository(tx).insert(
    {
      id: logId,
      entityType: 'recurring_occurrence',
      entityId: occurrence.id,
      actionType: 'update',
      previous: { id: occurrence.id, state: 'paid', transactionId },
      next: { id: occurrence.id, state: 'open', transactionId: null },
      groupId,
    },
    now,
  );
}

/**
 * The income the user said repeats, for the next income date (D-256): the one worth most over a
 * year, so a small rent never stands in for the salary. Null when none is tracked.
 */
export async function readPlannedIncome(repo: RecurringRepository, today: LocalDate): Promise<PlannedIncome | null> {
  const incomes = (await repo.listBills()).filter((bill) => bill.type === 'income' && bill.endedAt === null);
  if (incomes.length === 0) return null;
  const open = await repo.listOpen();
  const planned = await Promise.all(
    incomes.map(async (bill) =>
      plannedIncome(
        bill,
        usualAmount(bill, await repo.paidAmounts(bill.id, USUAL_WINDOW)).amountMinor,
        open.filter((row) => row.recurringId === bill.id).map((row) => row.dueDate),
        await repo.latestDueDate(bill.id),
        today,
      ),
    ),
  );
  planned.sort((a, b) => b.yearlyMinor - a.yearlyMinor || (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0));
  return planned[0] ?? null;
}

/** After undoing that delete: the due date is paid by the entry again, if it is still open. */
export async function relinkAfterRestore(tx: SqlExecutor, groupId: string, transactionId: string, now: string): Promise<void> {
  const logs = createActionLogRepository(tx);
  const repo = createRecurringRepository(tx);
  for (const entry of await logs.listGroup(groupId)) {
    if (entry.entityType !== 'recurring_occurrence') continue;
    const before = occurrenceSnapshot(entry.previous);
    if (before === null || before.transactionId !== transactionId) continue;
    await repo.transition(entry.entityId, 'open', 'paid', transactionId, now);
  }
}

export function createRecurringService(deps: RecurringServiceDeps): RecurringService {
  const clock = deps.clock ?? systemClock;
  const cache = deps.cache ?? createDerivedCache(deps.db, clock);

  async function trackedOf(repo: RecurringRepository, bill: Bill, open: readonly Occurrence[]): Promise<TrackedBill> {
    const usual = usualAmount(bill, await repo.paidAmounts(bill.id, USUAL_WINDOW));
    const first = open.find((row) => row.recurringId === bill.id) ?? null;
    return {
      bill,
      usual,
      nextDueDate: first?.dueDate ?? bill.nextDueDate,
      openOccurrenceId: first?.id ?? null,
      yearlyMinor: Math.min(MAX_AMOUNT_MINOR, usual.amountMinor * timesPerYear(bill.frequency, bill.intervalDays)),
    };
  }

  function logOccurrence(
    tx: SqlExecutor,
    occurrence: Occurrence,
    next: OccurrenceSnapshot,
    groupId: string,
    now: string,
  ): Promise<void> {
    return createActionLogRepository(tx).insert(
      {
        id: deps.newId(),
        entityType: 'recurring_occurrence',
        entityId: occurrence.id,
        actionType: 'update',
        previous: { id: occurrence.id, state: occurrence.state, transactionId: occurrence.transactionId },
        next,
        groupId,
      },
      now,
    );
  }

  async function openOccurrence(tx: SqlExecutor, id: string): Promise<Occurrence> {
    const occurrence = await createRecurringRepository(tx).findOccurrence(id);
    if (occurrence === null) throw new RecurringError('NOT_FOUND');
    if (occurrence.state !== 'open') throw new RecurringError('NOT_OPEN');
    return occurrence;
  }

  return {
    async overview(handSetIncomeDate) {
      const today = toLocalDate(clock());
      const now = toUtcTimestamp(clock());
      await deps.db.transaction((tx) => writeDueDates(createRecurringRepository(tx), deps.newId, today, now));

      const repo = createRecurringRepository(deps.db);
      const bills = await repo.listBills();
      const open = await repo.listOpen();
      const live = bills.filter((bill) => bill.endedAt === null);
      const tracked = await Promise.all(live.map((bill) => trackedOf(repo, bill, open)));
      tracked.sort((a, b) => (a.nextDueDate < b.nextDueDate ? -1 : a.nextDueDate > b.nextDueDate ? 1 : 0));
      const byId = new Map(tracked.map((item) => [item.bill.id, item]));

      let due: DueBill[] = [];
      if (open.length > 0) {
        const dates = open.map((row) => row.dueDate).sort();
        const from = addDays(dates[0] as string, -MATCH_WINDOW_DAYS);
        const until = addDays(dates[dates.length - 1] as string, MATCH_WINDOW_DAYS);
        const unlinked = {
          expense: await repo.unlinkedEntries('expense', from, until),
          income: await repo.unlinkedEntries('income', from, until),
        };
        const offered = new Set<string>();
        due = open.flatMap((row): DueBill[] => {
          const item = byId.get(row.recurringId);
          if (item === undefined) return [];
          const stage = dueStage(row.dueDate, today);
          const match =
            stage === 'upcoming' && daysBetween(today, row.dueDate) > MATCH_WINDOW_DAYS
              ? null
              : findLikelyPayment(item.bill, row.dueDate, item.usual, unlinked[item.bill.type].filter((entry) => !offered.has(entry.id)));
          if (match !== null) offered.add(match.id);
          return [
            {
              occurrenceId: row.id,
              bill: item.bill,
              dueDate: row.dueDate,
              stage,
              daysFromToday: daysBetween(today, row.dueDate),
              usual: item.usual,
              likelyPayment: match === null ? null : { transactionId: match.id, date: match.date, amountMinor: match.amountMinor },
              showCard: showsCard(row.dueDate, item.bill.remindDaysBefore, today),
              payTransactionId: deps.newId(),
            },
          ];
        });
      }

      const candidates = await cache.get(`bills.candidates.v${DETECTION_METHOD_VERSION}`, async () => {
        const history = await repo.expenseHistory(addDays(today, -DETECTION_LOOKBACK_DAYS), today);
        const dismissed = await repo.dismissedKeys(DISMISS_PREFIX);
        return detectBillCandidates(history, {
          today,
          tracked: live.filter((bill) => bill.type === 'expense').map((bill) => ({ merchantKey: bill.merchantKey, categoryId: bill.categoryId })),
          dismissed,
        });
      });
      // The repeating income is part of the key: a change to it does not touch the ledger version.
      const planned = await readPlannedIncome(repo, today);
      const income = await cache.get(`income.cycle.v2.${handSetIncomeDate ?? 'none'}.${planned === null ? 'none' : `${planned.nextDate}.${planned.amountMinor}.${planned.yearlyMinor}`}`, async () =>
        incomeCycle(await repo.incomeEvents(addDays(today, -INCOME_LOOKBACK_DAYS), today), today, handSetIncomeDate, planned),
      );

      return { today, due, tracked, ended: bills.filter((bill) => bill.endedAt !== null), candidates, income };
    },

    async detail(billId) {
      const repo = createRecurringRepository(deps.db);
      const bill = await repo.findBill(billId);
      if (bill === null) throw new RecurringError('NOT_FOUND');
      const open = await repo.openOccurrencesOf(billId);
      return { tracked: await trackedOf(repo, bill, open), history: await repo.history(billId, 12) };
    },

    async addBill(input) {
      const parsed = newBillInputSchema.safeParse(input);
      if (!parsed.success) throw new RecurringError('INVALID_INPUT', parsed.error.issues.map((issue) => issue.path.join('.')));
      const bill = parsed.data;
      const now = toUtcTimestamp(clock());
      const today = toLocalDate(clock());
      const status = await deps.db.transaction(async (tx) => {
        const category = await createCategoryRepository(tx).findActiveById(bill.categoryId);
        if (category === null || !fitsType(category.type, bill.type)) throw new RecurringError('CATEGORY_NOT_FOUND', ['categoryId']);
        const repo = createRecurringRepository(tx);
        if (!(await repo.insertBill(bill, now))) return 'already_saved' as const;
        await createActionLogRepository(tx).insert(
          { id: deps.newId(), entityType: 'recurring_expense', entityId: bill.id, actionType: 'create', previous: null, next: bill },
          now,
        );
        await writeDueDates(repo, deps.newId, today, now);
        return 'saved' as const;
      });
      return { status, billId: bill.id };
    },

    async updateBill(input) {
      const parsed = billEditInputSchema.safeParse(input);
      if (!parsed.success) throw new RecurringError('INVALID_INPUT', parsed.error.issues.map((issue) => issue.path.join('.')));
      const edit = parsed.data;
      const now = toUtcTimestamp(clock());
      const today = toLocalDate(clock());
      return deps.db.transaction(async (tx) => {
        const repo = createRecurringRepository(tx);
        const current = await repo.findBill(edit.id);
        if (current === null) throw new RecurringError('NOT_FOUND');
        if (current.updatedAt !== edit.expectedUpdatedAt) throw new RecurringError('CHANGED_ELSEWHERE');
        if (edit.categoryId !== current.categoryId) {
          const category = await createCategoryRepository(tx).findActiveById(edit.categoryId);
          if (category === null || !fitsType(category.type, current.type)) throw new RecurringError('CATEGORY_NOT_FOUND', ['categoryId']);
        }

        const open = await repo.openOccurrencesOf(current.id);
        const openNext = open.find((row) => row.dueDate >= today) ?? open[open.length - 1] ?? null;
        const currentNext = openNext?.dueDate ?? current.nextDueDate;
        const scheduleChanged =
          edit.frequency !== current.frequency || edit.intervalDays !== current.intervalDays || edit.nextDueDate !== currentNext;
        const same =
          !scheduleChanged &&
          edit.name === current.name &&
          edit.amountMinor === current.amountMinor &&
          edit.categoryId === current.categoryId &&
          edit.merchant === current.merchant &&
          edit.isVariable === current.isVariable &&
          edit.remindDaysBefore === current.remindDaysBefore;
        if (same) return { status: 'unchanged' as const };

        const groupId = deps.newId();
        if (scheduleChanged) {
          // Due dates the user has not acted on move with the new schedule; paid and skipped ones stay.
          const logs = createActionLogRepository(tx);
          for (const row of open) {
            if (row.dueDate < today && row.dueDate !== currentNext) continue;
            if (await repo.deleteOpenOccurrence(row.id)) {
              await logs.insert(
                {
                  id: deps.newId(),
                  entityType: 'recurring_occurrence',
                  entityId: row.id,
                  actionType: 'delete',
                  previous: { id: row.id, state: row.state, transactionId: null, dueDate: row.dueDate },
                  next: null,
                  groupId,
                },
                now,
              );
            }
          }
        }
        const anchorDate = scheduleChanged ? edit.nextDueDate : current.anchorDate;
        await repo.updateBill(current.id, { ...edit, anchorDate }, now);
        await createActionLogRepository(tx).insert(
          { id: deps.newId(), entityType: 'recurring_expense', entityId: current.id, actionType: 'update', previous: current, next: edit, groupId },
          now,
        );
        if (scheduleChanged) await repo.setNextDueDate(current.id, edit.nextDueDate);
        await writeDueDates(repo, deps.newId, today, now);
        return { status: 'updated' as const };
      });
    },

    async endBill(billId) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const repo = createRecurringRepository(tx);
        const bill = await repo.findBill(billId);
        if (bill === null) throw new RecurringError('NOT_FOUND');
        if (bill.endedAt !== null) return;
        await repo.setEnded(billId, now, now);
        await createActionLogRepository(tx).insert(
          { id: deps.newId(), entityType: 'recurring_expense', entityId: billId, actionType: 'update', previous: bill, next: { ...bill, endedAt: now } },
          now,
        );
      });
    },

    async resumeBill(billId) {
      const now = toUtcTimestamp(clock());
      const today = toLocalDate(clock());
      await deps.db.transaction(async (tx) => {
        const repo = createRecurringRepository(tx);
        const bill = await repo.findBill(billId);
        if (bill === null) throw new RecurringError('NOT_FOUND');
        if (bill.endedAt === null) return;
        await repo.setEnded(billId, null, now);
        await createActionLogRepository(tx).insert(
          { id: deps.newId(), entityType: 'recurring_expense', entityId: billId, actionType: 'update', previous: bill, next: { ...bill, endedAt: null } },
          now,
        );
        await writeDueDates(repo, deps.newId, today, now);
      });
    },

    async markPaid(input) {
      if (
        typeof input.occurrenceId !== 'string' ||
        typeof input.transactionId !== 'string' ||
        input.transactionId.length === 0 ||
        input.transactionId.length > 64 ||
        (input.amountMinor !== undefined &&
          (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || input.amountMinor > MAX_AMOUNT_MINOR))
      ) {
        throw new RecurringError('INVALID_INPUT');
      }
      const now = toUtcTimestamp(clock());
      const today = toLocalDate(clock());
      return deps.db.transaction(async (tx): Promise<PaidResult> => {
        const transactions = createTransactionRepository(tx);
        // The id was made when the card was built: a second tap finds it and writes nothing.
        if (await transactions.exists(input.transactionId)) {
          return { status: 'already_paid', transactionId: input.transactionId, undoGroupId: null, moneyPlaceName: null };
        }
        const occurrence = await openOccurrence(tx, input.occurrenceId);
        const repo = createRecurringRepository(tx);
        const bill = await repo.findBill(occurrence.recurringId);
        if (bill === null) throw new RecurringError('NOT_FOUND');
        const usual = usualAmount(bill, await repo.paidAmounts(bill.id, USUAL_WINDOW));

        // One tap asks nothing: the wallet that paid it last time, or the last used one. The message
        // after the tap names it, and the entry's page changes it (D-263).
        const wallets = createWalletRepository(tx);
        if (input.moneyPlaceId != null && !(await wallets.isActive(input.moneyPlaceId))) throw new RecurringError('INVALID_INPUT');
        const moneyPlaceId = input.moneyPlaceId !== undefined ? input.moneyPlaceId : ((await wallets.lastUsedForBill(bill.id)) ?? (await wallets.lastUsed(bill.type)));

        const transaction: NewTransaction = {
          id: input.transactionId,
          type: bill.type,
          amountMinor: input.amountMinor ?? usual.amountMinor,
          categoryId: bill.categoryId,
          merchant: bill.merchant,
          description: bill.name,
          notes: null,
          transactionDate: today,
          source: 'recurring',
          receiptId: null,
          moneyPlaceId,
        };
        const groupId = deps.newId();
        await transactions.insert(transaction, now);
        if (!(await repo.transition(occurrence.id, 'open', 'paid', transaction.id, now))) throw new RecurringError('NOT_OPEN');
        await createActionLogRepository(tx).insert(
          { id: deps.newId(), entityType: 'transaction', entityId: transaction.id, actionType: 'create', previous: null, next: transaction, groupId },
          now,
        );
        await logOccurrence(tx, occurrence, { id: occurrence.id, state: 'paid', transactionId: transaction.id }, groupId, now);
        const place = (await createHabitRepository(tx).listPlaces(false)).find((item) => item.id === moneyPlaceId);
        return { status: 'paid', transactionId: transaction.id, undoGroupId: groupId, moneyPlaceName: place?.name ?? null };
      });
    },

    async linkPayment(occurrenceId, transactionId) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const occurrence = await openOccurrence(tx, occurrenceId);
        const entry = await createTransactionRepository(tx).findSnapshot(transactionId);
        const repo = createRecurringRepository(tx);
        const bill = await repo.findBill(occurrence.recurringId);
        if (bill === null) throw new RecurringError('NOT_FOUND');
        if (entry === null || entry.deletedAt !== null || entry.type !== bill.type || (await repo.findOccurrenceByTransaction(transactionId)) !== null) {
          throw new RecurringError('NOT_LINKABLE');
        }
        const groupId = deps.newId();
        if (!(await repo.transition(occurrence.id, 'open', 'paid', transactionId, now))) throw new RecurringError('NOT_OPEN');
        await logOccurrence(tx, occurrence, { id: occurrence.id, state: 'paid', transactionId }, groupId, now);
        return { undoGroupId: groupId };
      });
    },

    async skip(occurrenceId) {
      const now = toUtcTimestamp(clock());
      return deps.db.transaction(async (tx) => {
        const occurrence = await openOccurrence(tx, occurrenceId);
        const groupId = deps.newId();
        if (!(await createRecurringRepository(tx).transition(occurrence.id, 'open', 'skipped', null, now))) {
          throw new RecurringError('NOT_OPEN');
        }
        await logOccurrence(tx, occurrence, { id: occurrence.id, state: 'skipped', transactionId: null }, groupId, now);
        return { undoGroupId: groupId };
      });
    },

    async undo(groupId) {
      const now = toUtcTimestamp(clock());
      await deps.db.transaction(async (tx) => {
        const logs = createActionLogRepository(tx);
        if (!(await logs.isGroupUndoable(groupId))) throw new RecurringError('CANNOT_UNDO');
        const entries = await logs.listGroup(groupId);
        const repo = createRecurringRepository(tx);
        const transactions = createTransactionRepository(tx);
        // Newest first, so the due date is reopened before its entry is removed.
        for (const entry of [...entries].reverse()) {
          if (entry.entityType === 'recurring_occurrence') {
            const before = occurrenceSnapshot(entry.previous);
            const after = occurrenceSnapshot(entry.next);
            if (before === null || after === null) throw new RecurringError('CANNOT_UNDO');
            if (!(await repo.transition(entry.entityId, after.state, before.state, before.transactionId, now))) {
              throw new RecurringError('CANNOT_UNDO');
            }
          } else if (entry.entityType === 'transaction' && entry.actionType === 'create') {
            const current = await transactions.findSnapshot(entry.entityId);
            if (current === null || current.deletedAt !== null) throw new RecurringError('CANNOT_UNDO');
            await transactions.setDeleted(entry.entityId, now, now);
          } else {
            // Bill edits are not undone from a card.
            throw new RecurringError('CANNOT_UNDO');
          }
        }
        await logs.markGroupUndone(groupId, now);
      });
    },

    async dismissCandidate(key) {
      if (typeof key !== 'string' || !key.startsWith(DISMISS_PREFIX) || key.length > 200) throw new RecurringError('INVALID_INPUT');
      await createRecurringRepository(deps.db).dismiss(deps.newId(), key, toUtcTimestamp(clock()));
    },

    async categoriesFor(type) {
      return (await createCategoryRepository(deps.db).listActive()).filter((category) => fitsType(category.type, type));
    },
  };
}
