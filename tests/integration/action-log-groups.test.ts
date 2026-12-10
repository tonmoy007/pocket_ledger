import { configureConnection } from '@/db/bootstrap';
import { migrate } from '@/db/migrate';
import { createActionLogRepository, type ActionLogRepository } from '@/db/repositories/action-log-repository';

import { createTestDatabase, type TestDatabase } from '../helpers/node-sqlite-executor';

const NOW = '2026-12-10T06:00:00.000Z';

describe('action log groups (D-48)', () => {
  let db: TestDatabase;
  let logs: ActionLogRepository;

  beforeEach(async () => {
    db = createTestDatabase();
    await configureConnection(db.executor);
    await migrate(db.executor);
    logs = createActionLogRepository(db.executor);
  });

  afterEach(() => db.close());

  const entry = (id: string, entityId: string, groupId?: string) =>
    logs.insert(
      { id, entityType: 'transaction', entityId, actionType: 'update', previous: { a: 1 }, next: { a: 2 }, groupId },
      NOW,
    );

  it('lists a group in the order written and keeps the group id', async () => {
    await entry('l2', 't1', 'g');
    await entry('l1', 't2', 'g');
    await entry('other', 't3');
    const group = await logs.listGroup('g');
    expect(group.map((log) => [log.id, log.groupId])).toEqual([
      ['l2', 'g'],
      ['l1', 'g'],
    ]);
    expect((await logs.findById('other'))?.groupId).toBeNull();
  });

  it('is undoable only while every entity still has the group as its newest entry', async () => {
    await entry('l1', 't1', 'g');
    await entry('l2', 't2', 'g');
    expect(await logs.isGroupUndoable('g')).toBe(true);

    await entry('later', 't2');
    expect(await logs.isGroupUndoable('g')).toBe(false);
  });

  it('allows several entries of the same group on one entity', async () => {
    await entry('l1', 't1', 'g');
    await entry('l2', 't1', 'g');
    expect(await logs.isGroupUndoable('g')).toBe(true);
  });

  it('is not undoable twice, nor when the group does not exist', async () => {
    await entry('l1', 't1', 'g');
    await logs.markGroupUndone('g', NOW);
    expect(await logs.isGroupUndoable('g')).toBe(false);
    expect(await logs.isGroupUndoable('missing')).toBe(false);
    expect((await logs.listGroup('g')).every((log) => log.undoneAt === NOW)).toBe(true);
  });

  it('refuses an unknown entity type on insert and hides one on read', async () => {
    await expect(
      logs.insert(
        // Simulates a caller bypassing the types: the schema in code is the guard since migration 005.
        { id: 'x', entityType: 'nonsense' as 'transaction', entityId: 'e', actionType: 'create', previous: null, next: null },
        NOW,
      ),
    ).rejects.toThrow();
    await db.executor.run(
      "INSERT INTO action_logs (id, entity_type, entity_id, action_type, created_at) VALUES ('raw', 'future_thing', 'e', 'create', ?)",
      [NOW],
    );
    expect(await logs.findById('raw')).toBeNull();
  });
});
