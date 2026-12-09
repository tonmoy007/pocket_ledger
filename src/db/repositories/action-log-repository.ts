import type { SqlExecutor } from '../sql-executor';

export interface NewActionLog {
  readonly id: string;
  readonly entityType: 'transaction' | 'receipt' | 'category' | 'budget' | 'recurring_expense';
  readonly entityId: string;
  readonly actionType: 'create' | 'update' | 'delete' | 'restore';
  /** State before and after, as plain data. Stored only in the encrypted database. */
  readonly previous: unknown;
  readonly next: unknown;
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
}

interface ActionLogRow {
  id: string;
  entity_type: NewActionLog['entityType'];
  entity_id: string;
  action_type: NewActionLog['actionType'];
  previous_data: string | null;
  new_data: string | null;
  created_at: string;
  undone_at: string | null;
}

export interface ActionLogRepository {
  insert(entry: NewActionLog, now: string): Promise<void>;
  findById(id: string): Promise<ActionLog | null>;
  /** Id of the newest log entry for an entity, in the order they were written. */
  latestIdFor(entityType: NewActionLog['entityType'], entityId: string): Promise<string | null>;
  markUndone(id: string, now: string): Promise<void>;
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
        `INSERT INTO action_logs (id, entity_type, entity_id, action_type, previous_data, new_data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.id,
          entry.entityType,
          entry.entityId,
          entry.actionType,
          entry.previous === null || entry.previous === undefined ? null : JSON.stringify(entry.previous),
          entry.next === null || entry.next === undefined ? null : JSON.stringify(entry.next),
          now,
        ],
      );
    },

    async findById(id) {
      const row = await db.getFirst<ActionLogRow>(
        `SELECT id, entity_type, entity_id, action_type, previous_data, new_data, created_at, undone_at
           FROM action_logs WHERE id = ?`,
        [id],
      );
      if (row === null) return null;
      return {
        id: row.id,
        entityType: row.entity_type,
        entityId: row.entity_id,
        actionType: row.action_type,
        previous: parseJson(row.previous_data),
        next: parseJson(row.new_data),
        createdAt: row.created_at,
        undoneAt: row.undone_at,
      };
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
  };
}
