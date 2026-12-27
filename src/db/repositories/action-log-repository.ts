import { z } from 'zod';

import type { SqlExecutor } from '../sql-executor';

/**
 * Entity types an action log entry may name. Since migration 005 the database no longer limits them
 * (D-47), so this schema is the guard: it is checked on every insert and every read.
 */
export const actionEntityTypeSchema = z.enum([
  'transaction',
  'receipt',
  'category',
  'budget',
  'recurring_expense',
  'recurring_occurrence',
  'pocket_check',
  'iou_entry',
  'pot',
  'pot_allocation',
  'pot_link',
  'money_place',
  'wallet_transfer',
  'receipt_link',
  'receipt_line',
  'item',
]);
export type ActionEntityType = z.infer<typeof actionEntityTypeSchema>;

export interface NewActionLog {
  readonly id: string;
  readonly entityType: ActionEntityType;
  readonly entityId: string;
  readonly actionType: 'create' | 'update' | 'delete' | 'restore';
  /** State before and after, as plain data. Stored only in the encrypted database. */
  readonly previous: unknown;
  readonly next: unknown;
  /** Shared by every entry of one action that writes several rows; undone together (D-48). */
  readonly groupId?: string;
}

export interface ActionLog {
  readonly id: string;
  readonly entityType: NewActionLog['entityType'];
  readonly entityId: string;
  readonly actionType: NewActionLog['actionType'];
  /** Parsed JSON, still untrusted: validate before use. */
  readonly previous: unknown;
  readonly next: unknown;
  readonly createdAt: string;
  readonly undoneAt: string | null;
  readonly groupId: string | null;
}

interface ActionLogRow {
  id: string;
  entity_type: string;
  entity_id: string;
  action_type: NewActionLog['actionType'];
  previous_data: string | null;
  new_data: string | null;
  created_at: string;
  undone_at: string | null;
  group_id: string | null;
}

export interface ActionLogRepository {
  insert(entry: NewActionLog, now: string): Promise<void>;
  findById(id: string): Promise<ActionLog | null>;
  /** Id of the newest log entry for an entity, in the order they were written. */
  latestIdFor(entityType: NewActionLog['entityType'], entityId: string): Promise<string | null>;
  markUndone(id: string, now: string): Promise<void>;
  /** Every entry of a group, in the order written. Empty when the group does not exist. */
  listGroup(groupId: string): Promise<ActionLog[]>;
  /**
   * True when the group exists, no entry of it is undone, and every entity it touched still has an
   * entry of this group as its newest entry (D-48). Otherwise undoing it would overwrite later work.
   */
  isGroupUndoable(groupId: string): Promise<boolean>;
  /** Marks every entry of a group undone, in the caller's transaction. */
  markGroupUndone(groupId: string, now: string): Promise<void>;
}

const SELECT_COLUMNS =
  'SELECT id, entity_type, entity_id, action_type, previous_data, new_data, created_at, undone_at, group_id FROM action_logs';

function toActionLog(row: ActionLogRow): ActionLog | null {
  const entityType = actionEntityTypeSchema.safeParse(row.entity_type);
  if (!entityType.success) return null;
  return {
    id: row.id,
    entityType: entityType.data,
    entityId: row.entity_id,
    actionType: row.action_type,
    previous: parseJson(row.previous_data),
    next: parseJson(row.new_data),
    createdAt: row.created_at,
    undoneAt: row.undone_at,
    groupId: row.group_id,
  };
}

function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function createActionLogRepository(db: SqlExecutor): ActionLogRepository {
  return {
    async insert(entry, now) {
      await db.run(
        `INSERT INTO action_logs (id, entity_type, entity_id, action_type, previous_data, new_data, created_at, group_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.id,
          actionEntityTypeSchema.parse(entry.entityType),
          entry.entityId,
          entry.actionType,
          entry.previous === null || entry.previous === undefined ? null : JSON.stringify(entry.previous),
          entry.next === null || entry.next === undefined ? null : JSON.stringify(entry.next),
          now,
          entry.groupId ?? null,
        ],
      );
    },

    async findById(id) {
      const row = await db.getFirst<ActionLogRow>(`${SELECT_COLUMNS} WHERE id = ?`, [id]);
      return row === null ? null : toActionLog(row);
    },

    async latestIdFor(entityType, entityId) {
      // rowid follows insertion order, so entries written within the same millisecond keep their order.
      const row = await db.getFirst<{ id: string }>(
        'SELECT id FROM action_logs WHERE entity_type = ? AND entity_id = ? ORDER BY rowid DESC LIMIT 1',
        [entityType, entityId],
      );
      return row?.id ?? null;
    },

    async markUndone(id, now) {
      await db.run('UPDATE action_logs SET undone_at = ? WHERE id = ?', [now, id]);
    },

    async listGroup(groupId) {
      const rows = await db.getAll<ActionLogRow>(`${SELECT_COLUMNS} WHERE group_id = ? ORDER BY rowid`, [groupId]);
      return rows.map(toActionLog).filter((entry): entry is ActionLog => entry !== null);
    },

    async isGroupUndoable(groupId) {
      // One reviewed query: the group has entries, none undone, and no entity it touched has a newer
      // entry outside the group.
      const row = await db.getFirst<{ entries: number; undone: number; overtaken: number }>(
        `SELECT
           count(*) AS entries,
           sum(g.undone_at IS NOT NULL) AS undone,
           sum(EXISTS (
             SELECT 1 FROM action_logs later
              WHERE later.entity_type = g.entity_type AND later.entity_id = g.entity_id
                AND later.rowid > g.rowid AND later.group_id IS NOT g.group_id
           )) AS overtaken
         FROM action_logs g WHERE g.group_id = ?`,
        [groupId],
      );
      return row !== null && row.entries > 0 && row.undone === 0 && row.overtaken === 0;
    },

    async markGroupUndone(groupId, now) {
      await db.run('UPDATE action_logs SET undone_at = ? WHERE group_id = ? AND undone_at IS NULL', [now, groupId]);
    },
  };
}
