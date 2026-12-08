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

export interface ActionLogRepository {
  insert(entry: NewActionLog, now: string): Promise<void>;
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
  };
}
