import type { LocalDate } from '@/domain/date/local-date';
import type { IncomeEvent } from '@/domain/income/income-cycle';
import { toMerchantKey } from '@/domain/merchant/merchant-key';
import type { Bill, MatchCandidate, NewBill, Occurrence, OccurrenceState } from '@/domain/recurring/bill';
import type { HistoryEntry } from '@/domain/recurring/detection';
import type { Frequency } from '@/domain/recurring/schedule';
import type { TransactionType } from '@/domain/transaction/transaction';

import type { SqlExecutor } from '../sql-executor';

import { LEDGER_CURRENCY_SQL } from './ledger-currency';

interface BillRow {
  id: string;
  type: TransactionType;
  name: string;
  amount_minor: number;
  category_id: string | null;
  merchant: string | null;
  merchant_key: string | null;
  frequency: Frequency;
  interval_days: number | null;
  start_date: string;
  next_due_date: string;
  is_variable: number;
  remind_days_before: number;
  origin: 'manual' | 'detected';
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

interface OccurrenceRow {
  id: string;
  recurring_id: string;
  due_date: string;
  state: OccurrenceState;
  transaction_id: string | null;
  updated_at: string;
}

const BILL_COLUMNS = `id, type, name, amount_minor, category_id, merchant, merchant_key, frequency, interval_days, start_date,
  next_due_date, is_variable, remind_days_before, origin, ended_at, created_at, updated_at`;
const OCCURRENCE_COLUMNS = 'id, recurring_id, due_date, state, transaction_id, updated_at';

function toBill(row: BillRow): Bill {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    amountMinor: row.amount_minor,
    categoryId: row.category_id,
    merchant: row.merchant,
    merchantKey: row.merchant_key,
    frequency: row.frequency,
    intervalDays: row.interval_days,
    anchorDate: row.start_date,
    nextDueDate: row.next_due_date,
    isVariable: row.is_variable === 1,
    remindDaysBefore: row.remind_days_before,
    origin: row.origin,
    endedAt: row.ended_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toOccurrence(row: OccurrenceRow): Occurrence {
  return {
    id: row.id,
    recurringId: row.recurring_id,
    dueDate: row.due_date,
    state: row.state,
    transactionId: row.transaction_id,
    updatedAt: row.updated_at,
  };
}

/** Bill fields as the repository writes them; the schedule restarts at `anchorDate`. */
export type BillRowFields = Omit<NewBill, 'id' | 'type' | 'origin' | 'nextDueDate'> & { readonly anchorDate: LocalDate };

export interface PaymentRecord {
  readonly occurrenceId: string;
  readonly dueDate: LocalDate;
  readonly state: OccurrenceState;
  readonly transactionId: string | null;
  /** The linked entry's amount and date, while it is live. */
  readonly amountMinor: number | null;
  readonly paidOn: LocalDate | null;
}

export interface RecurringRepository {
  /** Bills and repeating income not deleted, ended ones included, by next due date. Check `type`: income is never a bill to pay. */
  listBills(): Promise<Bill[]>;
  findBill(id: string): Promise<Bill | null>;
  /** Returns false when the id exists already. */
  insertBill(bill: NewBill, now: string): Promise<boolean>;
  updateBill(id: string, fields: BillRowFields, now: string): Promise<void>;
  setEnded(id: string, endedAt: string | null, now: string): Promise<void>;
  /** Housekeeping after due dates are written; does not touch `updated_at`, so it never conflicts with an edit. */
  setNextDueDate(id: string, date: LocalDate): Promise<void>;

  latestDueDate(billId: string): Promise<LocalDate | null>;
  openOccurrencesOf(billId: string): Promise<Occurrence[]>;
  /** Writes a due date once: a second insert of the same bill and date is ignored. */
  insertOccurrence(row: { id: string; recurringId: string; dueDate: LocalDate; state: 'open' | 'lapsed' }, now: string): Promise<void>;
  findOccurrence(id: string): Promise<Occurrence | null>;
  /** Removes a due date nobody acted on (still open), when the schedule moves. */
  deleteOpenOccurrence(id: string): Promise<boolean>;
  findOccurrenceByTransaction(transactionId: string): Promise<Occurrence | null>;
  /**
   * Moves a due date from `from` to `to` only if it is still in `from`; returns false otherwise,
   * so a second tap or a stale screen writes nothing.
   */
  transition(id: string, from: OccurrenceState, to: OccurrenceState, transactionId: string | null, now: string): Promise<boolean>;
  /** Open due dates of bills that are tracked (not ended, not deleted), oldest first. */
  listOpen(): Promise<Occurrence[]>;
  /** Amounts of the newest live payments of a bill, newest first. */
  paidAmounts(billId: string, limit: number): Promise<number[]>;
  /** The newest due dates of a bill with their payments, newest first. */
  history(billId: string, limit: number): Promise<PaymentRecord[]>;

  /** Live expenses in the date range, except reconcile entries (D-51), oldest first. */
  expenseHistory(from: LocalDate, to: LocalDate): Promise<HistoryEntry[]>;
  /** Live entries of one type in the range that settle no due date yet. */
  unlinkedEntries(type: TransactionType, from: LocalDate, to: LocalDate): Promise<MatchCandidate[]>;
  /** Live income entries in the range, except reconcile entries, oldest first. */
  incomeEvents(from: LocalDate, to: LocalDate): Promise<IncomeEvent[]>;

  dismissedKeys(prefix: string): Promise<Set<string>>;
  dismiss(id: string, key: string, now: string): Promise<void>;
}

export function createRecurringRepository(db: SqlExecutor): RecurringRepository {
  return {
    async listBills() {
      const rows = await db.getAll<BillRow>(
        `SELECT ${BILL_COLUMNS} FROM recurring_expenses WHERE deleted_at IS NULL ORDER BY next_due_date, rowid`,
      );
      return rows.map(toBill);
    },

    async findBill(id) {
      const row = await db.getFirst<BillRow>(`SELECT ${BILL_COLUMNS} FROM recurring_expenses WHERE id = ? AND deleted_at IS NULL`, [id]);
      return row === null ? null : toBill(row);
    },

    async insertBill(bill, now) {
      const result = await db.run(
        `INSERT OR IGNORE INTO recurring_expenses
           (id, name, type, amount_minor, currency, category_id, merchant, merchant_key, frequency, interval_days,
            start_date, next_due_date, origin, is_variable, remind_days_before, created_at, updated_at)
         VALUES (?, ?, ?, ?, ${LEDGER_CURRENCY_SQL}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bill.id,
          bill.name,
          bill.type,
          bill.amountMinor,
          bill.categoryId,
          bill.merchant,
          toMerchantKey(bill.merchant),
          bill.frequency,
          bill.intervalDays,
          bill.nextDueDate,
          bill.nextDueDate,
          bill.origin,
          bill.isVariable ? 1 : 0,
          bill.remindDaysBefore,
          now,
          now,
        ],
      );
      return result.changes === 1;
    },

    async updateBill(id, fields, now) {
      await db.run(
        `UPDATE recurring_expenses
            SET name = ?, amount_minor = ?, category_id = ?, merchant = ?, merchant_key = ?, frequency = ?,
                interval_days = ?, start_date = ?, next_due_date = ?, is_variable = ?, remind_days_before = ?, updated_at = ?
          WHERE id = ?`,
        [
          fields.name,
          fields.amountMinor,
          fields.categoryId,
          fields.merchant,
          toMerchantKey(fields.merchant),
          fields.frequency,
          fields.intervalDays,
          fields.anchorDate,
          fields.anchorDate,
          fields.isVariable ? 1 : 0,
          fields.remindDaysBefore,
          now,
          id,
        ],
      );
    },

    async setEnded(id, endedAt, now) {
      await db.run('UPDATE recurring_expenses SET ended_at = ?, updated_at = ? WHERE id = ?', [endedAt, now, id]);
    },

    async setNextDueDate(id, date) {
      await db.run('UPDATE recurring_expenses SET next_due_date = ? WHERE id = ? AND next_due_date IS NOT ?', [date, id, date]);
    },

    async latestDueDate(billId) {
      const row = await db.getFirst<{ d: string | null }>('SELECT max(due_date) AS d FROM recurring_occurrences WHERE recurring_id = ?', [billId]);
      return row?.d ?? null;
    },

    async openOccurrencesOf(billId) {
      const rows = await db.getAll<OccurrenceRow>(
        `SELECT ${OCCURRENCE_COLUMNS} FROM recurring_occurrences WHERE recurring_id = ? AND state = 'open' ORDER BY due_date`,
        [billId],
      );
      return rows.map(toOccurrence);
    },

    async insertOccurrence(row, now) {
      await db.run(
        `INSERT OR IGNORE INTO recurring_occurrences (id, recurring_id, due_date, state, transaction_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?)`,
        [row.id, row.recurringId, row.dueDate, row.state, now, now],
      );
    },

    async findOccurrence(id) {
      const row = await db.getFirst<OccurrenceRow>(`SELECT ${OCCURRENCE_COLUMNS} FROM recurring_occurrences WHERE id = ?`, [id]);
      return row === null ? null : toOccurrence(row);
    },

    async deleteOpenOccurrence(id) {
      const result = await db.run("DELETE FROM recurring_occurrences WHERE id = ? AND state = 'open'", [id]);
      return result.changes === 1;
    },

    async findOccurrenceByTransaction(transactionId) {
      const row = await db.getFirst<OccurrenceRow>(
        `SELECT ${OCCURRENCE_COLUMNS} FROM recurring_occurrences WHERE transaction_id = ?`,
        [transactionId],
      );
      return row === null ? null : toOccurrence(row);
    },

    async transition(id, from, to, transactionId, now) {
      const result = await db.run(
        'UPDATE recurring_occurrences SET state = ?, transaction_id = ?, updated_at = ? WHERE id = ? AND state = ?',
        [to, transactionId, now, id, from],
      );
      return result.changes === 1;
    },

    async listOpen() {
      const rows = await db.getAll<OccurrenceRow>(
        `SELECT o.id, o.recurring_id, o.due_date, o.state, o.transaction_id, o.updated_at
           FROM recurring_occurrences o
           JOIN recurring_expenses r ON r.id = o.recurring_id
          WHERE o.state = 'open' AND r.deleted_at IS NULL AND r.ended_at IS NULL
          ORDER BY o.due_date, o.rowid`,
      );
      return rows.map(toOccurrence);
    },

    async paidAmounts(billId, limit) {
      const rows = await db.getAll<{ amount_minor: number }>(
        `SELECT t.amount_minor
           FROM recurring_occurrences o
           JOIN transactions t ON t.id = o.transaction_id
          WHERE o.recurring_id = ? AND o.state = 'paid' AND t.deleted_at IS NULL
          ORDER BY o.due_date DESC
          LIMIT ?`,
        [billId, limit],
      );
      return rows.map((row) => row.amount_minor);
    },

    async history(billId, limit) {
      const rows = await db.getAll<{
        id: string;
        due_date: string;
        state: OccurrenceState;
        transaction_id: string | null;
        amount_minor: number | null;
        transaction_date: string | null;
      }>(
        `SELECT o.id, o.due_date, o.state, o.transaction_id, t.amount_minor, t.transaction_date
           FROM recurring_occurrences o
           LEFT JOIN transactions t ON t.id = o.transaction_id AND t.deleted_at IS NULL
          WHERE o.recurring_id = ?
          ORDER BY o.due_date DESC
          LIMIT ?`,
        [billId, limit],
      );
      return rows.map((row) => ({
        occurrenceId: row.id,
        dueDate: row.due_date,
        state: row.state,
        transactionId: row.transaction_id,
        amountMinor: row.amount_minor,
        paidOn: row.transaction_date,
      }));
    },

    async expenseHistory(from, to) {
      const rows = await db.getAll<{
        id: string;
        transaction_date: string;
        amount_minor: number;
        merchant_key: string | null;
        merchant: string | null;
        category_id: string | null;
      }>(
        `SELECT id, transaction_date, amount_minor, merchant_key, merchant, category_id
           FROM transactions
          WHERE transaction_date >= ? AND transaction_date <= ? AND deleted_at IS NULL
            AND type = 'expense' AND source <> 'reconcile'
          ORDER BY transaction_date, created_at`,
        [from, to],
      );
      return rows.map((row) => ({
        id: row.id,
        date: row.transaction_date,
        amountMinor: row.amount_minor,
        merchantKey: row.merchant_key,
        merchant: row.merchant,
        categoryId: row.category_id,
      }));
    },

    async unlinkedEntries(type, from, to) {
      const rows = await db.getAll<{
        id: string;
        transaction_date: string;
        amount_minor: number;
        merchant_key: string | null;
        category_id: string | null;
      }>(
        `SELECT t.id, t.transaction_date, t.amount_minor, t.merchant_key, t.category_id
           FROM transactions t
          WHERE t.transaction_date >= ? AND t.transaction_date <= ? AND t.deleted_at IS NULL
            AND t.type = ? AND t.source <> 'reconcile'
            AND NOT EXISTS (SELECT 1 FROM recurring_occurrences o WHERE o.transaction_id = t.id)
          ORDER BY t.transaction_date`,
        [from, to, type],
      );
      return rows.map((row) => ({
        id: row.id,
        date: row.transaction_date,
        amountMinor: row.amount_minor,
        merchantKey: row.merchant_key,
        categoryId: row.category_id,
      }));
    },

    async incomeEvents(from, to) {
      const rows = await db.getAll<{ transaction_date: string; amount_minor: number }>(
        `SELECT transaction_date, amount_minor
           FROM transactions
          WHERE transaction_date >= ? AND transaction_date <= ? AND deleted_at IS NULL
            AND type = 'income' AND source <> 'reconcile'
          ORDER BY transaction_date`,
        [from, to],
      );
      return rows.map((row) => ({ date: row.transaction_date, amountMinor: row.amount_minor }));
    },

    async dismissedKeys(prefix) {
      const rows = await db.getAll<{ insight_key: string }>(
        "SELECT insight_key FROM insight_dismissals WHERE substr(insight_key, 1, length(?)) = ?",
        [prefix, prefix],
      );
      return new Set(rows.map((row) => row.insight_key));
    },

    async dismiss(id, key, now) {
      await db.run('INSERT OR IGNORE INTO insight_dismissals (id, insight_key, dismissed_at) VALUES (?, ?, ?)', [id, key, now]);
    },
  };
}
