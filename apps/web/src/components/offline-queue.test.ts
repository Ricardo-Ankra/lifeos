import { describe, expect, it } from 'vitest';
import { createOfflineQueue, outcomeOf, type QueuedAction } from './offline-queue';

/** localStorage as far as the queue uses it, kept in a map so a "reload" can read it again. */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

const WEEK = '2026-12-14';

describe('createOfflineQueue', () => {
  it('keeps order across reloads', () => {
    const storage = memoryStorage();
    const queue = createOfflineQueue(storage);
    queue.add({ kind: 'confirm', planItemId: 'p1' });
    queue.add({ kind: 'mark', weekStart: WEEK, ingredientId: 'oats', mark: { ticked: true } });
    queue.add({ kind: 'skip', planItemId: 'p2' });

    const reloaded = createOfflineQueue(storage);
    expect(reloaded.list().map((a) => a.kind)).toEqual(['confirm', 'mark', 'skip']);
    expect(reloaded.list()).toEqual(queue.list());
    expect(storage.items.has('lifeos-offline-queue')).toBe(true);
  });

  it('a later mark replaces an earlier one for the same line', () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'mark', weekStart: WEEK, ingredientId: 'oats', mark: { ticked: true } });
    queue.add({ kind: 'mark', weekStart: WEEK, ingredientId: 'rice', mark: { ticked: true } });
    queue.add({ kind: 'mark', weekStart: '2026-12-21', ingredientId: 'oats', mark: { ticked: true } });
    queue.add({ kind: 'mark', weekStart: WEEK, ingredientId: 'oats', mark: { ticked: false } });

    const marks = queue.list().filter((a) => a.kind === 'mark');
    expect(marks.map((a) => [a.weekStart, a.ingredientId, a.mark])).toEqual([
      [WEEK, 'rice', { ticked: true }],
      ['2026-12-21', 'oats', { ticked: true }],
      [WEEK, 'oats', { ticked: false }],
    ]);
  });

  it('a later mark keeps the other flag of an earlier one for the same line', () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'mark', weekStart: WEEK, ingredientId: 'oats', mark: { ticked: true } });
    queue.add({ kind: 'mark', weekStart: WEEK, ingredientId: 'oats', mark: { alreadyHave: true } });
    expect(queue.list()).toEqual([
      expect.objectContaining({ kind: 'mark', ingredientId: 'oats', mark: { ticked: true, alreadyHave: true } }),
    ]);
  });

  it('replays in order and drops vanished targets', async () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'confirm', planItemId: 'A' });
    queue.add({ kind: 'skip', planItemId: 'B' });
    queue.add({ kind: 'confirm', planItemId: 'C' });
    const ran: string[] = [];
    await queue.replay(async (a) => {
      const id = (a as Extract<QueuedAction, { planItemId: string }>).planItemId;
      ran.push(id);
      return id === 'B' ? 'gone' : 'ok';
    });
    expect(ran).toEqual(['A', 'B', 'C']);
    expect(queue.list()).toEqual([]);
  });

  it('a retry stops the replay and keeps the rest', async () => {
    const storage = memoryStorage();
    const queue = createOfflineQueue(storage);
    queue.add({ kind: 'confirm', planItemId: 'A' });
    queue.add({ kind: 'skip', planItemId: 'B' });
    queue.add({ kind: 'confirm', planItemId: 'C' });
    const ran: string[] = [];
    await queue.replay(async (a) => {
      const id = (a as Extract<QueuedAction, { planItemId: string }>).planItemId;
      ran.push(id);
      return id === 'B' ? 'retry' : 'ok';
    });
    expect(ran).toEqual(['A', 'B']);
    expect(queue.list().map((a) => (a as Extract<QueuedAction, { planItemId: string }>).planItemId)).toEqual(['B', 'C']);
    expect(createOfflineQueue(storage).list()).toEqual(queue.list());
  });

  it('a thrown error counts as a retry', async () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'confirm', planItemId: 'A' });
    await queue.replay(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(queue.list()).toHaveLength(1);
  });

  it('never runs two replays at once', async () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'confirm', planItemId: 'A' });
    queue.add({ kind: 'confirm', planItemId: 'B' });
    const ran: string[] = [];
    const run = async (a: QueuedAction) => {
      ran.push((a as Extract<QueuedAction, { planItemId: string }>).planItemId);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return 'ok' as const;
    };
    await Promise.all([queue.replay(run), queue.replay(run)]);
    expect(ran).toEqual(['A', 'B']);
  });

  it('replays an action added while a replay is running', async () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'confirm', planItemId: 'A' });
    const ran: string[] = [];
    await queue.replay(async (a) => {
      const id = (a as Extract<QueuedAction, { planItemId: string }>).planItemId;
      ran.push(id);
      if (id === 'A') queue.add({ kind: 'skip', planItemId: 'B' });
      return 'ok';
    });
    expect(ran).toEqual(['A', 'B']);
    expect(queue.list()).toEqual([]);
  });

  it('tells subscribers about changes until they leave', async () => {
    const queue = createOfflineQueue(memoryStorage());
    let calls = 0;
    const leave = queue.subscribe(() => calls++);
    queue.add({ kind: 'confirm', planItemId: 'A' });
    await queue.replay(async () => 'ok');
    expect(calls).toBe(2);
    leave();
    queue.add({ kind: 'confirm', planItemId: 'B' });
    expect(calls).toBe(2);
  });

  it('gives the same list until it changes', () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'confirm', planItemId: 'A' });
    const first = queue.list();
    expect(queue.list()).toBe(first);
    queue.add({ kind: 'confirm', planItemId: 'B' });
    expect(queue.list()).not.toBe(first);
  });

  it.each([
    ['not JSON', '{oops'],
    ['not a list', '{"kind":"confirm"}'],
    ['a list of strings', '["a","b"]'],
  ])('reads stored data that is %s as an empty queue', (_name, stored) => {
    const queue = createOfflineQueue(memoryStorage({ 'lifeos-offline-queue': stored }));
    expect(queue.list()).toEqual([]);
    expect(queue.add({ kind: 'confirm', planItemId: 'A' })).toMatchObject({ kind: 'confirm', planItemId: 'A' });
    expect(queue.list()).toHaveLength(1);
  });

  it('drops stored entries that are not actions and keeps the rest', () => {
    const good = { id: 'x', kind: 'skip', planItemId: 'p1' };
    const stored = JSON.stringify([good, { id: 'y', kind: 'delete', planItemId: 'p2' }, { id: 'z', kind: 'mark' }]);
    expect(createOfflineQueue(memoryStorage({ 'lifeos-offline-queue': stored })).list()).toEqual([good]);
  });

  it('keeps working in memory when the storage refuses', () => {
    const queue = createOfflineQueue({
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    expect(queue.list()).toEqual([]);
    queue.add({ kind: 'confirm', planItemId: 'A' });
    expect(queue.list()).toHaveLength(1);
  });

  it('uses the key it is given', () => {
    const storage = memoryStorage();
    createOfflineQueue(storage, 'other-key').add({ kind: 'confirm', planItemId: 'A' });
    expect([...storage.items.keys()]).toEqual(['other-key']);
  });
});

describe('outcomeOf', () => {
  it('reads a result with no error as done', () => {
    expect(outcomeOf({})).toBe('ok');
  });

  it('reads a not-found or validation refusal as gone', () => {
    expect(outcomeOf({ error: 'That entry no longer exists.' })).toBe('gone');
    expect(outcomeOf({ error: 'Undo the skip first.' })).toBe('gone');
  });

  it('reads an unexpected server error, or no result at all, as a retry', () => {
    expect(outcomeOf({ error: 'Something went wrong. Try again.' })).toBe('retry');
    expect(outcomeOf(undefined)).toBe('retry');
  });
});
