import type { SpendClass } from '@/domain/category/default-categories';
import type { LocalDate } from '@/domain/date/local-date';
import type { IouRecord, Party } from '@/domain/habit/baki';
import type { IouKind } from '@/domain/habit/money-on-hand';
import type { BundledOccasion, Occasion } from '@/domain/habit/occasions';
import type { HabitRule, RuleStatus, RuleType } from '@/domain/habit/rules';
import type { Wish, WishState } from '@/domain/habit/wishes';
import type { WorthCandidate } from '@/domain/habit/worth-it';

import type { SqlExecutor } from '../sql-executor';

/**
 * SQL for the habit loop's phases H3 and H2 (SRS §23.5, migration 012): Baki Khata, wishes,
 * Worth it? tags, occasions, rules and the story log, and the reads behind How am I doing.
 * Parameterized, reviewed queries only (invariant 4). Reconcile entries stay out of every pattern
 * read (D-51).
 */

export interface LoopRepository {
  // Baki Khata
  listParties(): Promise<Party[]>;
  findParty(id: string): Promise<Party | null>;
  listIous(partyId: string | null): Promise<IouRecord[]>;
  setPartyKind(id: string, kind: 'person' | 'shop', now: string): Promise<void>;
  renameParty(id: string, name: string, nameKey: string, now: string): Promise<void>;
  /** Live iou records of an entry (shop credit), for a delete and its undo. */
  iousOfTransaction(transactionId: string): Promise<{ id: string }[]>;

  // Paste-a-Message
  findByExternalRef(hash: string): Promise<{ id: string; date: LocalDate } | null>;

  // Wishes
  listWishes(states: readonly WishState[]): Promise<Wish[]>;
  findWish(id: string): Promise<Wish | null>;
  insertWish(row: { id: string; name: string; amountMinor: number; note: string | null; addedOn: LocalDate }, now: string): Promise<boolean>;
  setWishState(id: string, state: WishState, remindedOn: LocalDate | null, transactionId: string | null, now: string): Promise<void>;

  // Worth it?
  worthCandidates(date: LocalDate): Promise<WorthCandidate[]>;
  setTag(transactionId: string, worthIt: boolean, now: string): Promise<void>;
  deleteTag(transactionId: string): Promise<void>;
  findTag(transactionId: string): Promise<{ worthIt: boolean; taggedAt: string } | null>;
  /** Tags on live entries dated in `[from, to]`, with the entry's category and date. */
  tagsBetween(from: LocalDate, to: LocalDate): Promise<{ transactionId: string; categoryId: string | null; worthIt: boolean; date: LocalDate }[]>;

  // Occasions
  listOccasions(): Promise<Occasion[]>;
  findOccasion(id: string): Promise<Occasion | null>;
  upsertBundled(row: { id: string; key: BundledOccasion; enabled: boolean }, now: string): Promise<void>;
  insertOccasion(row: { id: string; name: string; date: LocalDate; repeatsYearly: boolean }, now: string): Promise<void>;
  updateOccasion(id: string, patch: { enabled?: boolean; dateOverride?: LocalDate | null; name?: string; potId?: string | null }, now: string): Promise<void>;
  deleteOccasion(id: string, now: string): Promise<void>;
  setPotTarget(potId: string, targetMinor: number | null, targetDate: LocalDate | null, now: string): Promise<void>;
  potTargets(): Promise<Map<string, { targetMinor: number | null; targetDate: LocalDate | null }>>;
  /** Live expenses dated in `[from, to]` without reconcile entries, for an occasion's cost. */
  expensesIn(from: LocalDate, to: LocalDate): Promise<{ id: string; date: LocalDate; amountMinor: number; categoryId: string | null }[]>;
  /** Allocations to a pot from incomes dated on or before `until`. */
  allocatedToPot(potId: string, until: LocalDate): Promise<number>;

  // Rules
  activeRule(): Promise<HabitRule | null>;
  latestRules(limit: number): Promise<HabitRule[]>;
  findRule(id: string): Promise<HabitRule | null>;
  insertRule(rule: HabitRule & { previousId: string | null }, now: string): Promise<void>;
  setRuleStatus(id: string, status: RuleStatus, now: string): Promise<void>;
  /** Live expenses in the rule's target over its week, one row per entry. */
  ruleSpends(rule: HabitRule): Promise<{ date: LocalDate; amountMinor: number }[]>;
  /** The user's usual week in a category: total of the 8 weeks before `before`, without reconcile entries. */
  categoryTotal(categoryId: string, from: LocalDate, to: LocalDate): Promise<number>;

  // Story
  storyFor(weekFrom: LocalDate): Promise<{ id: string; factKeys: string[]; ruleId: string | null } | null>;
  recentStoryKeys(beforeWeek: LocalDate, limit: number): Promise<string[]>;
  insertStory(row: { id: string; weekFrom: LocalDate; factKeys: readonly string[] }, now: string): Promise<boolean>;
  setStoryRule(weekFrom: LocalDate, ruleId: string, now: string): Promise<void>;
  /** Counts for facts: checks and bills paid in a range. */
  weekCounts(from: LocalDate, to: LocalDate): Promise<{ checks: number; billsPaid: number }>;

  // How am I doing
  checkGaps(limit: number): Promise<{ checkId: string; date: LocalDate; untrackedMinor: number; loggedMinor: number }[]>;
  incomeSplits(from: LocalDate): Promise<{ id: string; date: LocalDate; savedAt: string; splitAt: string | null }[]>;
  dailyNet(from: LocalDate, to: LocalDate): Promise<{ date: LocalDate; incomeMinor: number; expenseMinor: number }[]>;
}

interface WishRow {
  id: string;
  name: string;
  amount_minor: number;
  note: string | null;
  added_on: string;
  state: WishState;
  reminded_on: string | null;
  transaction_id: string | null;
}

function toWish(row: WishRow): Wish {
  return {
    id: row.id,
    name: row.name,
    amountMinor: row.amount_minor,
    note: row.note,
    addedOn: row.added_on,
    state: row.state,
    remindedOn: row.reminded_on,
    transactionId: row.transaction_id,
  };
}

interface OccasionRow {
  id: string;
  bundled_key: BundledOccasion | null;
  name: string | null;
  enabled: number;
  date_override: string | null;
  repeats_yearly: number;
  pot_id: string | null;
}

function toOccasion(row: OccasionRow): Occasion {
  return {
    id: row.id,
    bundledKey: row.bundled_key,
    name: row.name,
    enabled: row.enabled === 1,
    dateOverride: row.date_override,
    repeatsYearly: row.repeats_yearly === 1,
    potId: row.pot_id,
  };
}

interface RuleRow {
  id: string;
  rule_type: RuleType;
  category_id: string | null;
  merchant_key: string | null;
  merchant: string | null;
  cap_minor: number | null;
  starts_on: string;
  ends_on: string;
  status: RuleStatus;
}

function toRule(row: RuleRow): HabitRule {
  return {
    id: row.id,
    ruleType: row.rule_type,
    categoryId: row.category_id,
    merchantKey: row.merchant_key,
    merchant: row.merchant,
    capMinor: row.cap_minor,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
  };
}

const RULE_COLUMNS = 'id, rule_type, category_id, merchant_key, merchant, cap_minor, starts_on, ends_on, status';
const WISH_COLUMNS = 'id, name, amount_minor, note, added_on, state, reminded_on, transaction_id';
const OCCASION_COLUMNS = 'id, bundled_key, name, enabled, date_override, repeats_yearly, pot_id';

export function createLoopRepository(db: SqlExecutor): LoopRepository {
  return {
    async listParties() {
      const rows = await db.getAll<{ id: string; name: string; kind: 'person' | 'shop' }>(
        'SELECT id, name, kind FROM parties WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE',
      );
      return rows.map((row) => ({ id: row.id, name: row.name, kind: row.kind }));
    },

    async findParty(id) {
      const row = await db.getFirst<{ id: string; name: string; kind: 'person' | 'shop' }>('SELECT id, name, kind FROM parties WHERE id = ? AND deleted_at IS NULL', [id]);
      return row === null ? null : { id: row.id, name: row.name, kind: row.kind };
    },

    async listIous(partyId) {
      const rows = await db.getAll<{ id: string; party_id: string; kind: IouKind; amount_minor: number; entry_date: string; note: string | null; transaction_id: string | null; created_at: string }>(
        `SELECT id, party_id, kind, amount_minor, entry_date, note, transaction_id, created_at FROM iou_entries
          WHERE deleted_at IS NULL AND (?1 IS NULL OR party_id = ?1)
          ORDER BY entry_date DESC, created_at DESC LIMIT 2000`,
        [partyId],
      );
      return rows.map((row) => ({
        id: row.id,
        partyId: row.party_id,
        kind: row.kind,
        amountMinor: row.amount_minor,
        date: row.entry_date,
        note: row.note,
        transactionId: row.transaction_id,
        createdAt: row.created_at,
      }));
    },

    async setPartyKind(id, kind, now) {
      await db.run('UPDATE parties SET kind = ?, updated_at = ? WHERE id = ?', [kind, now, id]);
    },

    async renameParty(id, name, nameKey, now) {
      await db.run('UPDATE parties SET name = ?, name_key = ?, updated_at = ? WHERE id = ?', [name, nameKey, now, id]);
    },

    async iousOfTransaction(transactionId) {
      return db.getAll<{ id: string }>('SELECT id FROM iou_entries WHERE transaction_id = ? AND deleted_at IS NULL', [transactionId]);
    },

    async findByExternalRef(hash) {
      const row = await db.getFirst<{ id: string; transaction_date: string }>(
        'SELECT id, transaction_date FROM transactions WHERE external_ref_hash = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1',
        [hash],
      );
      return row === null ? null : { id: row.id, date: row.transaction_date };
    },

    async listWishes(states) {
      if (states.length === 0) return [];
      const rows = await db.getAll<WishRow>(
        `SELECT ${WISH_COLUMNS} FROM wishes WHERE state IN (${states.map(() => '?').join(', ')}) ORDER BY added_on DESC, created_at DESC LIMIT 200`,
        [...states],
      );
      return rows.map(toWish);
    },

    async findWish(id) {
      const row = await db.getFirst<WishRow>(`SELECT ${WISH_COLUMNS} FROM wishes WHERE id = ?`, [id]);
      return row === null ? null : toWish(row);
    },

    async insertWish(row, now) {
      const result = await db.run(
        `INSERT INTO wishes (id, name, amount_minor, note, added_on, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        [row.id, row.name, row.amountMinor, row.note, row.addedOn, now, now],
      );
      return result.changes > 0;
    },

    async setWishState(id, state, remindedOn, transactionId, now) {
      await db.run(
        `UPDATE wishes SET state = ?, reminded_on = COALESCE(?, reminded_on), transaction_id = COALESCE(?, transaction_id),
                resolved_at = CASE WHEN ? = 'waiting' THEN NULL ELSE ? END, updated_at = ? WHERE id = ?`,
        [state, remindedOn, transactionId, state, now, now, id],
      );
    },

    async worthCandidates(date) {
      const rows = await db.getAll<{
        id: string;
        amount_minor: number;
        category_id: string | null;
        merchant_key: string | null;
        spend_class: SpendClass | null;
        source: string;
        transaction_date: string;
        created_at: string;
        tagged: number;
      }>(
        `SELECT t.id, t.amount_minor, t.category_id, t.merchant_key, c.spend_class, t.source, t.transaction_date, t.created_at,
                (g.transaction_id IS NOT NULL) AS tagged
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           LEFT JOIN transaction_tags g ON g.transaction_id = t.id
          WHERE t.deleted_at IS NULL AND t.type = 'expense' AND t.transaction_date = ?
          ORDER BY t.amount_minor DESC LIMIT 50`,
        [date],
      );
      return rows.map((row) => ({
        id: row.id,
        amountMinor: row.amount_minor,
        categoryId: row.category_id,
        merchantKey: row.merchant_key,
        spendClass: row.spend_class,
        source: row.source,
        date: row.transaction_date,
        createdAt: row.created_at,
        tagged: row.tagged === 1,
      }));
    },

    async setTag(transactionId, worthIt, now) {
      await db.run(
        `INSERT INTO transaction_tags (transaction_id, worth_it, tagged_at) VALUES (?, ?, ?)
         ON CONFLICT (transaction_id) DO UPDATE SET worth_it = excluded.worth_it, tagged_at = excluded.tagged_at`,
        [transactionId, worthIt ? 1 : 0, now],
      );
    },

    async deleteTag(transactionId) {
      await db.run('DELETE FROM transaction_tags WHERE transaction_id = ?', [transactionId]);
    },

    async findTag(transactionId) {
      const row = await db.getFirst<{ worth_it: number; tagged_at: string }>('SELECT worth_it, tagged_at FROM transaction_tags WHERE transaction_id = ?', [transactionId]);
      return row === null ? null : { worthIt: row.worth_it === 1, taggedAt: row.tagged_at };
    },

    async tagsBetween(from, to) {
      const rows = await db.getAll<{ transaction_id: string; category_id: string | null; worth_it: number; transaction_date: string }>(
        `SELECT g.transaction_id, t.category_id, g.worth_it, t.transaction_date
           FROM transaction_tags g JOIN transactions t ON t.id = g.transaction_id
          WHERE t.deleted_at IS NULL AND t.transaction_date >= ? AND t.transaction_date <= ?`,
        [from, to],
      );
      return rows.map((row) => ({ transactionId: row.transaction_id, categoryId: row.category_id, worthIt: row.worth_it === 1, date: row.transaction_date }));
    },

    async listOccasions() {
      const rows = await db.getAll<OccasionRow>(`SELECT ${OCCASION_COLUMNS} FROM occasions WHERE deleted_at IS NULL ORDER BY created_at`);
      return rows.map(toOccasion);
    },

    async findOccasion(id) {
      const row = await db.getFirst<OccasionRow>(`SELECT ${OCCASION_COLUMNS} FROM occasions WHERE id = ? AND deleted_at IS NULL`, [id]);
      return row === null ? null : toOccasion(row);
    },

    async upsertBundled(row, now) {
      await db.run(
        `INSERT INTO occasions (id, bundled_key, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (bundled_key) DO UPDATE SET enabled = excluded.enabled, deleted_at = NULL, updated_at = excluded.updated_at`,
        [row.id, row.key, row.enabled ? 1 : 0, now, now],
      );
    },

    async insertOccasion(row, now) {
      await db.run(
        `INSERT INTO occasions (id, name, enabled, date_override, repeats_yearly, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        [row.id, row.name, row.date, row.repeatsYearly ? 1 : 0, now, now],
      );
    },

    async updateOccasion(id, patch, now) {
      const current = await db.getFirst<OccasionRow>(`SELECT ${OCCASION_COLUMNS} FROM occasions WHERE id = ?`, [id]);
      if (current === null) return;
      await db.run('UPDATE occasions SET enabled = ?, date_override = ?, name = ?, pot_id = ?, updated_at = ? WHERE id = ?', [
        patch.enabled === undefined ? current.enabled : patch.enabled ? 1 : 0,
        patch.dateOverride === undefined ? current.date_override : patch.dateOverride,
        patch.name === undefined ? current.name : patch.name,
        patch.potId === undefined ? current.pot_id : patch.potId,
        now,
        id,
      ]);
    },

    async deleteOccasion(id, now) {
      await db.run('UPDATE occasions SET deleted_at = ?, enabled = 0, updated_at = ? WHERE id = ? AND bundled_key IS NULL', [now, now, id]);
    },

    async setPotTarget(potId, targetMinor, targetDate, now) {
      await db.run('UPDATE pots SET target_minor = ?, target_date = ?, updated_at = ? WHERE id = ?', [targetMinor, targetDate, now, potId]);
    },

    async potTargets() {
      const rows = await db.getAll<{ id: string; target_minor: number | null; target_date: string | null }>(
        'SELECT id, target_minor, target_date FROM pots WHERE archived_at IS NULL',
      );
      return new Map(rows.map((row) => [row.id, { targetMinor: row.target_minor, targetDate: row.target_date }]));
    },

    async expensesIn(from, to) {
      const rows = await db.getAll<{ id: string; transaction_date: string; amount_minor: number; category_id: string | null }>(
        `SELECT id, transaction_date, amount_minor, category_id FROM transactions
          WHERE deleted_at IS NULL AND type = 'expense' AND source <> 'reconcile'
            AND transaction_date >= ? AND transaction_date <= ?
          ORDER BY amount_minor DESC LIMIT 500`,
        [from, to],
      );
      return rows.map((row) => ({ id: row.id, date: row.transaction_date, amountMinor: row.amount_minor, categoryId: row.category_id }));
    },

    async allocatedToPot(potId, until) {
      const row = await db.getFirst<{ total: number | null }>(
        `SELECT SUM(a.amount_minor) AS total FROM pot_allocations a JOIN transactions t ON t.id = a.income_transaction_id
          WHERE a.pot_id = ? AND t.deleted_at IS NULL AND t.transaction_date <= ?`,
        [potId, until],
      );
      return row?.total ?? 0;
    },

    async activeRule() {
      const row = await db.getFirst<RuleRow>(`SELECT ${RULE_COLUMNS} FROM habit_rules WHERE status = 'active' LIMIT 1`);
      return row === null ? null : toRule(row);
    },

    async latestRules(limit) {
      const rows = await db.getAll<RuleRow>(`SELECT ${RULE_COLUMNS} FROM habit_rules ORDER BY starts_on DESC, created_at DESC LIMIT ?`, [limit]);
      return rows.map(toRule);
    },

    async findRule(id) {
      const row = await db.getFirst<RuleRow>(`SELECT ${RULE_COLUMNS} FROM habit_rules WHERE id = ?`, [id]);
      return row === null ? null : toRule(row);
    },

    async insertRule(rule, now) {
      await db.run(
        `INSERT INTO habit_rules (id, rule_type, category_id, merchant_key, merchant, cap_minor, starts_on, ends_on, status, previous_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [rule.id, rule.ruleType, rule.categoryId, rule.merchantKey, rule.merchant, rule.capMinor, rule.startsOn, rule.endsOn, rule.status, rule.previousId, now, now],
      );
    },

    async setRuleStatus(id, status, now) {
      await db.run('UPDATE habit_rules SET status = ?, updated_at = ? WHERE id = ?', [status, now, id]);
    },

    async ruleSpends(rule) {
      const rows = await db.getAll<{ transaction_date: string; amount_minor: number }>(
        `SELECT transaction_date, SUM(amount_minor) AS amount_minor FROM category_spending
          WHERE deleted_at IS NULL AND type = 'expense' AND source <> 'reconcile'
            AND transaction_date >= ? AND transaction_date <= ?
            AND ((? IS NOT NULL AND category_id = ?) OR (? IS NOT NULL AND merchant_key = ?))
          GROUP BY transaction_id`,
        [rule.startsOn, rule.endsOn, rule.categoryId, rule.categoryId, rule.merchantKey, rule.merchantKey],
      );
      return rows.map((row) => ({ date: row.transaction_date, amountMinor: row.amount_minor }));
    },

    async categoryTotal(categoryId, from, to) {
      const row = await db.getFirst<{ total: number | null }>(
        `SELECT SUM(amount_minor) AS total FROM category_spending
          WHERE deleted_at IS NULL AND type = 'expense' AND source <> 'reconcile' AND category_id = ?
            AND transaction_date >= ? AND transaction_date <= ?`,
        [categoryId, from, to],
      );
      return row?.total ?? 0;
    },

    async storyFor(weekFrom) {
      const row = await db.getFirst<{ id: string; fact_keys: string; rule_id: string | null }>('SELECT id, fact_keys, rule_id FROM story_log WHERE week_from = ?', [weekFrom]);
      if (row === null) return null;
      let keys: string[] = [];
      try {
        const parsed: unknown = JSON.parse(row.fact_keys);
        if (Array.isArray(parsed)) keys = parsed.filter((key): key is string => typeof key === 'string');
      } catch {
        keys = [];
      }
      return { id: row.id, factKeys: keys, ruleId: row.rule_id };
    },

    async recentStoryKeys(beforeWeek, limit) {
      const rows = await db.getAll<{ fact_keys: string }>('SELECT fact_keys FROM story_log WHERE week_from < ? ORDER BY week_from DESC LIMIT ?', [beforeWeek, limit]);
      const keys: string[] = [];
      for (const row of rows) {
        try {
          const parsed: unknown = JSON.parse(row.fact_keys);
          if (Array.isArray(parsed)) keys.push(...parsed.filter((key): key is string => typeof key === 'string'));
        } catch {
          // An unreadable row only loses novelty for that week.
        }
      }
      return keys;
    },

    async insertStory(row, now) {
      const result = await db.run(
        `INSERT INTO story_log (id, week_from, fact_keys, shown_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (week_from) DO NOTHING`,
        [row.id, row.weekFrom, JSON.stringify(row.factKeys), now, now],
      );
      return result.changes > 0;
    },

    async setStoryRule(weekFrom, ruleId, now) {
      await db.run('UPDATE story_log SET rule_id = ?, updated_at = ? WHERE week_from = ?', [ruleId, now, weekFrom]);
    },

    async weekCounts(from, to) {
      const row = await db.getFirst<{ checks: number; bills: number }>(
        `SELECT (SELECT count(*) FROM pocket_checks WHERE deleted_at IS NULL AND as_of_date >= ?1 AND as_of_date <= ?2) AS checks,
                (SELECT count(*) FROM transactions WHERE deleted_at IS NULL AND source = 'recurring' AND type = 'expense'
                   AND transaction_date >= ?1 AND transaction_date <= ?2) AS bills`,
        [from, to],
      );
      return { checks: row?.checks ?? 0, billsPaid: row?.bills ?? 0 };
    },

    async checkGaps(limit) {
      const checks = await db.getAll<{ id: string; as_of_date: string }>(
        'SELECT id, as_of_date FROM pocket_checks WHERE deleted_at IS NULL ORDER BY as_of_date DESC, counted_at DESC LIMIT ?',
        [limit + 1],
      );
      const result: { checkId: string; date: LocalDate; untrackedMinor: number; loggedMinor: number }[] = [];
      for (const [index, check] of checks.entries()) {
        const previous = checks[index + 1];
        if (previous === undefined) break;
        const row = await db.getFirst<{ untracked: number | null; logged: number | null }>(
          `SELECT
             (SELECT SUM(t.amount_minor) FROM transactions t JOIN reconcile_links l ON l.transaction_id = t.id
               WHERE l.check_id = ?1 AND t.deleted_at IS NULL AND t.type = 'expense') AS untracked,
             (SELECT SUM(amount_minor) FROM transactions WHERE deleted_at IS NULL AND type = 'expense' AND source <> 'reconcile'
               AND transaction_date > ?2 AND transaction_date <= ?3) AS logged`,
          [check.id, previous.as_of_date, check.as_of_date],
        );
        result.push({ checkId: check.id, date: check.as_of_date, untrackedMinor: row?.untracked ?? 0, loggedMinor: row?.logged ?? 0 });
      }
      return result;
    },

    async incomeSplits(from) {
      const rows = await db.getAll<{ id: string; transaction_date: string; created_at: string; split_at: string | null }>(
        `SELECT t.id, t.transaction_date, t.created_at, (SELECT MIN(a.created_at) FROM pot_allocations a WHERE a.income_transaction_id = t.id) AS split_at
           FROM transactions t
          WHERE t.deleted_at IS NULL AND t.type = 'income' AND t.source <> 'reconcile' AND t.transaction_date >= ?
          ORDER BY t.created_at LIMIT 100`,
        [from],
      );
      return rows.map((row) => ({ id: row.id, date: row.transaction_date, savedAt: row.created_at, splitAt: row.split_at }));
    },

    async dailyNet(from, to) {
      const rows = await db.getAll<{ transaction_date: string; income: number; expense: number }>(
        `SELECT transaction_date,
                SUM(CASE WHEN type = 'income' THEN amount_minor ELSE 0 END) AS income,
                SUM(CASE WHEN type = 'expense' THEN amount_minor ELSE 0 END) AS expense
           FROM transactions WHERE deleted_at IS NULL AND transaction_date >= ? AND transaction_date <= ?
          GROUP BY transaction_date ORDER BY transaction_date`,
        [from, to],
      );
      return rows.map((row) => ({ date: row.transaction_date, incomeMinor: row.income, expenseMinor: row.expense }));
    },
  };
}
