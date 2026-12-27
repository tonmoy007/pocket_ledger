import type { LocalDate } from '@/domain/date/local-date';
import type { CountAnchor, IouKind, MoneyMove } from '@/domain/habit/money-on-hand';
import type { MoneyPlace, MoneyPlaceKind } from '@/domain/habit/pocket-check';
import type { Allocation, Pot, PotKind } from '@/domain/habit/pots';
import type { WalletMove } from '@/domain/habit/wallets';

import type { SqlExecutor } from '../sql-executor';

/**
 * SQL for the habit loop's first phase (SRS §23.3, §23.9): money places, counts, lending records,
 * pots and card state. Parameterized, reviewed queries only (invariant 4). Reconcile entries are
 * left out of every pattern read (D-51).
 */

export interface CheckRow {
  readonly id: string;
  readonly asOfDate: LocalDate;
  readonly countedAt: string;
  readonly totalMinor: number;
  readonly expectedMinor: number | null;
}

export interface PotLink {
  readonly id: string;
  readonly potId: string;
  readonly categoryId: string | null;
  readonly recurringId: string | null;
}

export interface IncomeRow {
  readonly id: string;
  readonly amountMinor: number;
  readonly date: LocalDate;
  readonly createdAt: string;
}

export interface SplitRow {
  readonly incomeTransactionId: string;
  readonly incomeDate: LocalDate;
  /** The income's amount now. */
  readonly currentIncomeMinor: number;
  /** The amount the split was made for: differs when the income was edited after (stale). */
  readonly splitIncomeMinor: number;
  readonly allocations: readonly Allocation[];
}

export interface TodayExpense {
  readonly id: string;
  readonly amountMinor: number;
  readonly createdAt: string;
  readonly source: string;
  readonly spendClass: string | null;
}

export interface UsageCounts {
  readonly entries: number;
  readonly checks: number;
  readonly splits: number;
  readonly billsPaid: number;
  /** Reconcile expenses and all expenses in the range, only to compute a coarse share. */
  readonly reconcileMinor: number;
  readonly expenseMinor: number;
}

export interface HabitRepository {
  // Money places
  listPlaces(includeArchived: boolean): Promise<MoneyPlace[]>;
  insertPlace(place: { id: string; name: string; kind: MoneyPlaceKind }, now: string): Promise<boolean>;
  renamePlace(id: string, name: string, now: string): Promise<void>;
  setPlaceArchived(id: string, archivedAt: string | null, now: string): Promise<void>;

  // Counts
  latestCheck(): Promise<CheckRow | null>;
  findCheck(id: string): Promise<(CheckRow & { deletedAt: string | null }) | null>;
  recentChecks(limit: number): Promise<CheckRow[]>;
  insertCheck(row: CheckRow, now: string): Promise<boolean>;
  setCheckDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
  insertSnapshot(row: { id: string; checkId: string; placeId: string; amountMinor: number }, now: string): Promise<void>;
  snapshotsOf(checkId: string): Promise<{ placeId: string; amountMinor: number }[]>;
  linkReconcile(transactionId: string, checkId: string, now: string): Promise<void>;
  /** The live Untracked entry a count made, if any. */
  untrackedEntryOf(checkId: string): Promise<{ transactionId: string; amountMinor: number } | null>;

  // Lending
  findPartyByKey(nameKey: string): Promise<{ id: string } | null>;
  insertParty(row: { id: string; name: string; nameKey: string; kind?: 'person' | 'shop' }, now: string): Promise<void>;
  insertIou(
    row: {
      id: string;
      partyId: string;
      kind: IouKind;
      amountMinor: number;
      date: LocalDate;
      checkId: string | null;
      note?: string | null;
      transactionId?: string | null;
      /** The wallet the money went out of or came into (D-262). */
      moneyPlaceId?: string | null;
    },
    now: string,
  ): Promise<void>;
  /** Per person: money lent minus money repaid to me, live records only. */
  lentByParty(): Promise<{ partyId: string; name: string; outstandingMinor: number }[]>;
  setIouDeleted(id: string, deletedAt: string | null, now: string): Promise<void>;
  findIou(id: string): Promise<{ id: string; deletedAt: string | null } | null>;

  /** Live entries and lending records dated in `[from, to]`, with the count that made them. */
  moves(from: LocalDate, to: LocalDate): Promise<WalletMove[]>;
  /** Live expenses in `[from, to]` without reconcile entries. */
  spendBetween(from: LocalDate, to: LocalDate): Promise<number>;
  todayExpenses(today: LocalDate): Promise<TodayExpense[]>;
  /**
   * Everyday spending per day in `[from, to]` (not essential, not a bill's Paid, not reconcile),
   * one value per day that has any.
   */
  dailyEverydaySpend(from: LocalDate, to: LocalDate): Promise<{ date: LocalDate; totalMinor: number }[]>;
  firstEntryDate(): Promise<LocalDate | null>;
  /** Live expenses saved after `since` and dated on or before `until`, without reconcile entries. */
  laterExpenses(since: string, until: LocalDate): Promise<{ id: string; amountMinor: number; date: LocalDate; createdAt: string }[]>;

  // Pots
  listPots(includeArchived: boolean): Promise<Pot[]>;
  insertPot(pot: { id: string; name: string; kind: PotKind }, now: string): Promise<boolean>;
  renamePot(id: string, name: string, now: string): Promise<void>;
  setPotArchived(id: string, archivedAt: string | null, now: string): Promise<void>;
  listLinks(): Promise<PotLink[]>;
  insertLink(link: PotLink, now: string): Promise<void>;
  deleteLink(id: string): Promise<boolean>;

  // Splits
  incomesBetween(from: LocalDate, to: LocalDate): Promise<IncomeRow[]>;
  findIncome(id: string): Promise<IncomeRow | null>;
  allocationsOf(incomeId: string): Promise<(Allocation & { id: string; incomeAmountMinor: number })[]>;
  insertAllocation(row: { id: string; potId: string; incomeId: string; amountMinor: number; incomeAmountMinor: number }, now: string): Promise<void>;
  deleteAllocation(id: string): Promise<boolean>;
  /** The newest live income that has a split, dated on or before `today`. */
  latestSplit(today: LocalDate): Promise<SplitRow | null>;
  /** Spending per pot in `[from, to]`: a bill's link wins over its entry's category link. */
  potSpending(from: LocalDate, to: LocalDate): Promise<Map<string, number>>;

  /** Changes only the amount of an entry (an Untracked entry made smaller after a backdated entry). */
  setTransactionAmount(id: string, amountMinor: number, now: string): Promise<void>;

  /** Counts for the beta report: no amounts, names or categories leave this query. */
  usageCounts(from: LocalDate, to: LocalDate): Promise<UsageCounts>;

  // Cards
  dismissCard(key: string, today: LocalDate, now: string): Promise<void>;
  /** Card keys dismissed on `today`, or ever for keys that never come back. */
  dismissedOn(keys: readonly string[]): Promise<Map<string, LocalDate>>;
}

interface PlaceRow {
  id: string;
  name: string;
  kind: MoneyPlaceKind;
  sort_order: number;
  archived_at: string | null;
}

interface PotRow {
  id: string;
  name: string;
  kind: PotKind;
  sort_order: number;
  archived_at: string | null;
}

interface CheckDbRow {
  id: string;
  as_of_date: string;
  counted_at: string;
  total_minor: number;
  expected_minor: number | null;
  deleted_at?: string | null;
}

function toCheck(row: CheckDbRow): CheckRow {
  return { id: row.id, asOfDate: row.as_of_date, countedAt: row.counted_at, totalMinor: row.total_minor, expectedMinor: row.expected_minor };
}

const CHECK_COLUMNS = 'id, as_of_date, counted_at, total_minor, expected_minor';

export function toAnchor(check: CheckRow): CountAnchor {
  return { checkId: check.id, asOfDate: check.asOfDate, countedAt: check.countedAt, totalMinor: check.totalMinor };
}

export function createHabitRepository(db: SqlExecutor): HabitRepository {
  return {
    async listPlaces(includeArchived) {
      const rows = await db.getAll<PlaceRow>(
        `SELECT id, name, kind, sort_order, archived_at FROM money_places
          WHERE (? = 1 OR archived_at IS NULL) ORDER BY sort_order, rowid`,
        [includeArchived ? 1 : 0],
      );
      return rows.map((row) => ({ id: row.id, name: row.name, kind: row.kind, sortOrder: row.sort_order, archivedAt: row.archived_at }));
    },

    async insertPlace(place, now) {
      const result = await db.run(
        `INSERT OR IGNORE INTO money_places (id, name, kind, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM money_places), ?, ?)`,
        [place.id, place.name, place.kind, now, now],
      );
      return result.changes === 1;
    },

    async renamePlace(id, name, now) {
      await db.run('UPDATE money_places SET name = ?, updated_at = ? WHERE id = ?', [name, now, id]);
    },

    async setPlaceArchived(id, archivedAt, now) {
      await db.run('UPDATE money_places SET archived_at = ?, updated_at = ? WHERE id = ?', [archivedAt, now, id]);
    },

    async latestCheck() {
      const row = await db.getFirst<CheckDbRow>(
        `SELECT ${CHECK_COLUMNS} FROM pocket_checks WHERE deleted_at IS NULL ORDER BY as_of_date DESC, counted_at DESC LIMIT 1`,
      );
      return row === null ? null : toCheck(row);
    },

    async findCheck(id) {
      const row = await db.getFirst<CheckDbRow>(`SELECT ${CHECK_COLUMNS}, deleted_at FROM pocket_checks WHERE id = ?`, [id]);
      return row === null ? null : { ...toCheck(row), deletedAt: row.deleted_at ?? null };
    },

    async recentChecks(limit) {
      const rows = await db.getAll<CheckDbRow>(
        `SELECT ${CHECK_COLUMNS} FROM pocket_checks WHERE deleted_at IS NULL ORDER BY as_of_date DESC, counted_at DESC LIMIT ?`,
        [limit],
      );
      return rows.map(toCheck);
    },

    async insertCheck(row, now) {
      const result = await db.run(
        `INSERT OR IGNORE INTO pocket_checks (id, as_of_date, counted_at, total_minor, expected_minor, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [row.id, row.asOfDate, row.countedAt, row.totalMinor, row.expectedMinor, now, now],
      );
      return result.changes === 1;
    },

    async setCheckDeleted(id, deletedAt, now) {
      await db.run('UPDATE pocket_checks SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async insertSnapshot(row, now) {
      await db.run(
        'INSERT INTO balance_snapshots (id, check_id, money_place_id, amount_minor, created_at) VALUES (?, ?, ?, ?, ?)',
        [row.id, row.checkId, row.placeId, row.amountMinor, now],
      );
    },

    async snapshotsOf(checkId) {
      const rows = await db.getAll<{ money_place_id: string; amount_minor: number }>(
        'SELECT money_place_id, amount_minor FROM balance_snapshots WHERE check_id = ? ORDER BY rowid',
        [checkId],
      );
      return rows.map((row) => ({ placeId: row.money_place_id, amountMinor: row.amount_minor }));
    },

    async linkReconcile(transactionId, checkId, now) {
      await db.run('INSERT INTO reconcile_links (transaction_id, check_id, created_at) VALUES (?, ?, ?)', [transactionId, checkId, now]);
    },

    async untrackedEntryOf(checkId) {
      const row = await db.getFirst<{ id: string; amount_minor: number }>(
        `SELECT t.id, t.amount_minor FROM reconcile_links l JOIN transactions t ON t.id = l.transaction_id
          WHERE l.check_id = ? AND t.deleted_at IS NULL AND t.category_id = 'cat_untracked' AND t.type = 'expense'
          ORDER BY t.rowid LIMIT 1`,
        [checkId],
      );
      return row === null ? null : { transactionId: row.id, amountMinor: row.amount_minor };
    },

    async findPartyByKey(nameKey) {
      return db.getFirst<{ id: string }>('SELECT id FROM parties WHERE name_key = ? AND deleted_at IS NULL ORDER BY rowid LIMIT 1', [nameKey]);
    },

    async insertParty(row, now) {
      await db.run('INSERT INTO parties (id, name, name_key, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
        row.id,
        row.name,
        row.nameKey,
        row.kind ?? 'person',
        now,
        now,
      ]);
    },

    async insertIou(row, now) {
      await db.run(
        `INSERT INTO iou_entries (id, party_id, kind, amount_minor, entry_date, check_id, note, transaction_id, money_place_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [row.id, row.partyId, row.kind, row.amountMinor, row.date, row.checkId, row.note ?? null, row.transactionId ?? null, row.moneyPlaceId ?? null, now, now],
      );
    },

    async lentByParty() {
      const rows = await db.getAll<{ party_id: string; name: string; outstanding: number }>(
        `SELECT p.id AS party_id, p.name,
                SUM(CASE i.kind WHEN 'lent' THEN i.amount_minor WHEN 'repaid_to_me' THEN -i.amount_minor ELSE 0 END) AS outstanding
           FROM iou_entries i JOIN parties p ON p.id = i.party_id
          WHERE i.deleted_at IS NULL AND i.kind IN ('lent', 'repaid_to_me')
          GROUP BY p.id ORDER BY p.name`,
      );
      return rows.map((row) => ({ partyId: row.party_id, name: row.name, outstandingMinor: row.outstanding }));
    },

    async setIouDeleted(id, deletedAt, now) {
      await db.run('UPDATE iou_entries SET deleted_at = ?, updated_at = ? WHERE id = ?', [deletedAt, now, id]);
    },

    async findIou(id) {
      const row = await db.getFirst<{ id: string; deleted_at: string | null }>('SELECT id, deleted_at FROM iou_entries WHERE id = ?', [id]);
      return row === null ? null : { id: row.id, deletedAt: row.deleted_at };
    },

    async moves(from, to) {
      const rows = await db.getAll<{ id: string; kind: MoneyMove['kind']; amount_minor: number; date: string; created_at: string; check_id: string | null; money_place_id: string | null }>(
        `SELECT t.id, t.type AS kind, t.amount_minor, t.transaction_date AS date, t.created_at, l.check_id, t.money_place_id
           FROM transactions t LEFT JOIN reconcile_links l ON l.transaction_id = t.id
          WHERE t.deleted_at IS NULL AND t.transaction_date >= ? AND t.transaction_date <= ?
         UNION ALL
         SELECT i.id, i.kind, i.amount_minor, i.entry_date AS date, i.created_at, i.check_id, i.money_place_id
           FROM iou_entries i
          WHERE i.deleted_at IS NULL AND i.entry_date >= ? AND i.entry_date <= ?`,
        [from, to, from, to],
      );
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        amountMinor: row.amount_minor,
        date: row.date,
        createdAt: row.created_at,
        checkId: row.check_id,
        placeId: row.money_place_id,
      }));
    },

    async spendBetween(from, to) {
      const row = await db.getFirst<{ total: number | null }>(
        `SELECT SUM(amount_minor) AS total FROM transactions
          WHERE deleted_at IS NULL AND type = 'expense' AND source <> 'reconcile'
            AND transaction_date >= ? AND transaction_date <= ?`,
        [from, to],
      );
      return row?.total ?? 0;
    },

    async todayExpenses(today) {
      const rows = await db.getAll<{ id: string; amount_minor: number; created_at: string; source: string; spend_class: string | null }>(
        `SELECT t.transaction_id AS id, t.amount_minor, t.created_at, t.source, c.spend_class
           FROM category_spending t LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.deleted_at IS NULL AND t.type = 'expense' AND t.sphere = 'household' AND t.transaction_date = ?`,
        [today],
      );
      return rows.map((row) => ({ id: row.id, amountMinor: row.amount_minor, createdAt: row.created_at, source: row.source, spendClass: row.spend_class }));
    },

    async dailyEverydaySpend(from, to) {
      const rows = await db.getAll<{ date: string; total: number }>(
        `SELECT t.transaction_date AS date, SUM(t.amount_minor) AS total
           FROM category_spending t LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.deleted_at IS NULL AND t.type = 'expense' AND t.source NOT IN ('reconcile', 'recurring') AND t.sphere = 'household'
            AND (c.spend_class IS NULL OR c.spend_class <> 'essential')
            AND t.transaction_date >= ? AND t.transaction_date <= ?
          GROUP BY t.transaction_date ORDER BY t.transaction_date`,
        [from, to],
      );
      return rows.map((row) => ({ date: row.date, totalMinor: row.total }));
    },

    async firstEntryDate() {
      const row = await db.getFirst<{ first: string | null }>('SELECT MIN(transaction_date) AS first FROM transactions WHERE deleted_at IS NULL');
      return row?.first ?? null;
    },

    async laterExpenses(since, until) {
      const rows = await db.getAll<{ id: string; amount_minor: number; date: string; created_at: string }>(
        `SELECT id, amount_minor, transaction_date AS date, created_at FROM transactions
          WHERE deleted_at IS NULL AND type = 'expense' AND source <> 'reconcile'
            AND created_at > ? AND transaction_date <= ?
          ORDER BY created_at LIMIT 50`,
        [since, until],
      );
      return rows.map((row) => ({ id: row.id, amountMinor: row.amount_minor, date: row.date, createdAt: row.created_at }));
    },

    async listPots(includeArchived) {
      const rows = await db.getAll<PotRow>(
        `SELECT id, name, kind, sort_order, archived_at FROM pots WHERE (? = 1 OR archived_at IS NULL)
          ORDER BY CASE kind WHEN 'personal' THEN 1 ELSE 0 END, sort_order, rowid`,
        [includeArchived ? 1 : 0],
      );
      return rows.map((row) => ({ id: row.id, name: row.name, kind: row.kind, sortOrder: row.sort_order, archivedAt: row.archived_at }));
    },

    async insertPot(pot, now) {
      const result = await db.run(
        `INSERT OR IGNORE INTO pots (id, name, kind, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM pots), ?, ?)`,
        [pot.id, pot.name, pot.kind, now, now],
      );
      return result.changes === 1;
    },

    async renamePot(id, name, now) {
      await db.run('UPDATE pots SET name = ?, updated_at = ? WHERE id = ?', [name, now, id]);
    },

    async setPotArchived(id, archivedAt, now) {
      await db.run('UPDATE pots SET archived_at = ?, updated_at = ? WHERE id = ?', [archivedAt, now, id]);
    },

    async listLinks() {
      const rows = await db.getAll<{ id: string; pot_id: string; category_id: string | null; recurring_id: string | null }>(
        'SELECT id, pot_id, category_id, recurring_id FROM pot_links ORDER BY rowid',
      );
      return rows.map((row) => ({ id: row.id, potId: row.pot_id, categoryId: row.category_id, recurringId: row.recurring_id }));
    },

    async insertLink(link, now) {
      await db.run('INSERT INTO pot_links (id, pot_id, category_id, recurring_id, created_at) VALUES (?, ?, ?, ?, ?)', [
        link.id,
        link.potId,
        link.categoryId,
        link.recurringId,
        now,
      ]);
    },

    async deleteLink(id) {
      return (await db.run('DELETE FROM pot_links WHERE id = ?', [id])).changes === 1;
    },

    async incomesBetween(from, to) {
      const rows = await db.getAll<{ id: string; amount_minor: number; date: string; created_at: string }>(
        `SELECT id, amount_minor, transaction_date AS date, created_at FROM transactions
          WHERE deleted_at IS NULL AND type = 'income' AND source <> 'reconcile'
            AND transaction_date >= ? AND transaction_date <= ?
          ORDER BY transaction_date, created_at`,
        [from, to],
      );
      return rows.map((row) => ({ id: row.id, amountMinor: row.amount_minor, date: row.date, createdAt: row.created_at }));
    },

    async findIncome(id) {
      const row = await db.getFirst<{ id: string; amount_minor: number; date: string; created_at: string }>(
        `SELECT id, amount_minor, transaction_date AS date, created_at FROM transactions
          WHERE id = ? AND deleted_at IS NULL AND type = 'income'`,
        [id],
      );
      return row === null ? null : { id: row.id, amountMinor: row.amount_minor, date: row.date, createdAt: row.created_at };
    },

    async allocationsOf(incomeId) {
      const rows = await db.getAll<{ id: string; pot_id: string; amount_minor: number; income_amount_minor: number }>(
        'SELECT id, pot_id, amount_minor, income_amount_minor FROM pot_allocations WHERE income_transaction_id = ? ORDER BY rowid',
        [incomeId],
      );
      return rows.map((row) => ({ id: row.id, potId: row.pot_id, amountMinor: row.amount_minor, incomeAmountMinor: row.income_amount_minor }));
    },

    async insertAllocation(row, now) {
      await db.run(
        `INSERT INTO pot_allocations (id, pot_id, income_transaction_id, amount_minor, income_amount_minor, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [row.id, row.potId, row.incomeId, row.amountMinor, row.incomeAmountMinor, now],
      );
    },

    async deleteAllocation(id) {
      return (await db.run('DELETE FROM pot_allocations WHERE id = ?', [id])).changes === 1;
    },

    async latestSplit(today) {
      // Deleting the income hides its split; undoing the delete brings both back (SRS §23.5.3).
      const income = await db.getFirst<{ id: string; date: string; amount_minor: number }>(
        `SELECT t.id, t.transaction_date AS date, t.amount_minor FROM transactions t
          WHERE t.deleted_at IS NULL AND t.type = 'income' AND t.transaction_date <= ?
            AND EXISTS (SELECT 1 FROM pot_allocations a WHERE a.income_transaction_id = t.id)
          ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT 1`,
        [today],
      );
      if (income === null) return null;
      const rows = await db.getAll<{ pot_id: string; amount_minor: number; income_amount_minor: number }>(
        'SELECT pot_id, amount_minor, income_amount_minor FROM pot_allocations WHERE income_transaction_id = ? ORDER BY rowid',
        [income.id],
      );
      return {
        incomeTransactionId: income.id,
        incomeDate: income.date,
        currentIncomeMinor: income.amount_minor,
        splitIncomeMinor: rows[0]?.income_amount_minor ?? income.amount_minor,
        allocations: rows.map((row) => ({ potId: row.pot_id, amountMinor: row.amount_minor })),
      };
    },

    async potSpending(from, to) {
      const rows = await db.getAll<{ pot_id: string; total: number }>(
        `SELECT COALESCE(bill_link.pot_id, cat_link.pot_id) AS pot_id, SUM(t.amount_minor) AS total
           FROM category_spending t
           LEFT JOIN recurring_occurrences o ON o.transaction_id = t.transaction_id AND o.state = 'paid'
           LEFT JOIN pot_links bill_link ON bill_link.recurring_id = o.recurring_id
           LEFT JOIN pot_links cat_link ON cat_link.category_id = t.category_id
          WHERE t.deleted_at IS NULL AND t.type = 'expense'
            AND t.transaction_date >= ? AND t.transaction_date <= ?
            AND COALESCE(bill_link.pot_id, cat_link.pot_id) IS NOT NULL
          GROUP BY COALESCE(bill_link.pot_id, cat_link.pot_id)`,
        [from, to],
      );
      return new Map(rows.map((row) => [row.pot_id, row.total]));
    },

    async setTransactionAmount(id, amountMinor, now) {
      await db.run('UPDATE transactions SET amount_minor = ?, updated_at = ? WHERE id = ?', [amountMinor, now, id]);
    },

    async usageCounts(from, to) {
      const row = await db.getFirst<{
        entries: number;
        checks: number;
        splits: number;
        bills_paid: number;
        reconcile: number | null;
        expense: number | null;
      }>(
        `SELECT
           (SELECT count(*) FROM transactions WHERE deleted_at IS NULL AND source <> 'reconcile'
              AND transaction_date >= ?1 AND transaction_date <= ?2) AS entries,
           (SELECT count(*) FROM pocket_checks WHERE deleted_at IS NULL AND as_of_date >= ?1 AND as_of_date <= ?2) AS checks,
           (SELECT count(DISTINCT a.income_transaction_id) FROM pot_allocations a JOIN transactions t ON t.id = a.income_transaction_id
             WHERE t.deleted_at IS NULL AND t.transaction_date >= ?1 AND t.transaction_date <= ?2) AS splits,
           (SELECT count(*) FROM transactions WHERE deleted_at IS NULL AND source = 'recurring' AND type = 'expense'
              AND transaction_date >= ?1 AND transaction_date <= ?2) AS bills_paid,
           (SELECT SUM(amount_minor) FROM transactions WHERE deleted_at IS NULL AND type = 'expense' AND source = 'reconcile'
              AND transaction_date >= ?1 AND transaction_date <= ?2) AS reconcile,
           (SELECT SUM(amount_minor) FROM transactions WHERE deleted_at IS NULL AND type = 'expense'
              AND transaction_date >= ?1 AND transaction_date <= ?2) AS expense`,
        [from, to],
      );
      return {
        entries: row?.entries ?? 0,
        checks: row?.checks ?? 0,
        splits: row?.splits ?? 0,
        billsPaid: row?.bills_paid ?? 0,
        reconcileMinor: row?.reconcile ?? 0,
        expenseMinor: row?.expense ?? 0,
      };
    },

    async dismissCard(key, today, now) {
      await db.run(
        `INSERT INTO loop_card_state (card_key, dismissed_on, created_at) VALUES (?, ?, ?)
         ON CONFLICT (card_key) DO UPDATE SET dismissed_on = excluded.dismissed_on`,
        [key, today, now],
      );
    },

    async dismissedOn(keys) {
      if (keys.length === 0) return new Map();
      const rows = await db.getAll<{ card_key: string; dismissed_on: string }>(
        `SELECT card_key, dismissed_on FROM loop_card_state WHERE card_key IN (${keys.map(() => '?').join(', ')})`,
        keys,
      );
      return new Map(rows.map((row) => [row.card_key, row.dismissed_on]));
    },
  };
}
