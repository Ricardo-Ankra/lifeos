import { describe, expect, it, vi } from 'vitest';
import { SOMETHING_WRONG } from '@/server/errors';
import {
  createOfflineQueue,
  createReplayer,
  isPending,
  outcomeOf,
  sendOrQueueWith,
  type Outcome,
  type QueuedAction,
} from './offline-queue';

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

const planId = (a: QueuedAction) =>
  a.kind === 'mark'
    ? a.ingredientId
    : a.kind === 'workoutDone'
      ? a.workout.plannedId
      : a.kind === 'workoutSkip'
        ? a.plannedId
        : a.planItemId;

const WORKOUT = {
  workoutId: '00000000-0000-4000-8000-000000000001',
  plannedId: 'w1',
  day: '2026-12-16',
  name: 'HIIT',
  activity: 'hiit',
  minutes: 45,
};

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

  it('shares one queue between two tabs over the same storage', async () => {
    const storage = memoryStorage();
    const app = createOfflineQueue(storage);
    const tab = createOfflineQueue(storage);
    app.add({ kind: 'confirm', planItemId: 'A' });
    tab.add({ kind: 'skip', planItemId: 'B' });
    // Each add reads storage first, so neither tab overwrites the other's change.
    expect(tab.list().map(planId)).toEqual(['A', 'B']);

    const heard = vi.fn();
    app.subscribe(heard);
    app.reload();
    expect(app.list().map(planId)).toEqual(['A', 'B']);
    expect(heard).toHaveBeenCalledTimes(1);
    const same = app.list();
    app.reload();
    expect(app.list()).toBe(same);
    expect(heard).toHaveBeenCalledTimes(1);

    const ran: string[] = [];
    await tab.replay(async (a) => {
      ran.push(planId(a));
      return 'ok';
    });
    expect(ran).toEqual(['A', 'B']);
    // The other tab has nothing stale left to send.
    await app.replay(async (a) => {
      ran.push(planId(a));
      return 'ok';
    });
    expect(ran).toEqual(['A', 'B']);
    expect(app.list()).toEqual([]);
  });

  it('does not replay an action another tab has already sent', async () => {
    const storage = memoryStorage();
    const app = createOfflineQueue(storage);
    const tab = createOfflineQueue(storage);
    app.add({ kind: 'confirm', planItemId: 'A' });
    app.add({ kind: 'confirm', planItemId: 'B' });
    const ran: string[] = [];
    await app.replay(async (a) => {
      ran.push(planId(a));
      // While A is on its way, the other tab replays the whole queue, B included.
      if (planId(a) === 'A') await tab.replay(async () => 'ok');
      return 'ok';
    });
    expect(ran).toEqual(['A']);
  });

  it('counts an action that never settles as a retry, and can replay again after', async () => {
    const queue = createOfflineQueue(memoryStorage(), undefined, { actionTimeoutMs: 20 });
    queue.add({ kind: 'confirm', planItemId: 'A' });
    await queue.replay(() => new Promise<Outcome>(() => {}));
    expect(queue.list()).toHaveLength(1);
    await queue.replay(async () => 'ok');
    expect(queue.list()).toEqual([]);
  });

  it('counts an action that throws before it starts as a retry', async () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'confirm', planItemId: 'A' });
    await queue.replay(() => {
      throw new Error('boom');
    });
    expect(queue.list()).toHaveLength(1);
  });

  it('replays again after a replay that found nothing to send', async () => {
    const queue = createOfflineQueue(memoryStorage());
    await queue.replay(async () => 'ok');
    queue.add({ kind: 'confirm', planItemId: 'A' });
    const ran: string[] = [];
    await queue.replay(async (a) => {
      ran.push(planId(a));
      return 'ok';
    });
    expect(ran).toEqual(['A']);
  });

  it('keeps a waiting Mark done whole across reloads, and drops one that is not well formed', () => {
    const storage = memoryStorage();
    const queue = createOfflineQueue(storage);
    const other = { ...WORKOUT, plannedId: 'w2', name: 'Sled work', activity: null, kcal: 312.5 };
    queue.add({ kind: 'workoutDone', workout: WORKOUT });
    queue.add({ kind: 'workoutDone', workout: other });
    queue.add({ kind: 'workoutSkip', plannedId: 'w3' });
    const reloaded = createOfflineQueue(storage).list();
    expect(reloaded).toEqual(queue.list());
    expect(reloaded).toMatchObject([
      { kind: 'workoutDone', workout: WORKOUT },
      { kind: 'workoutDone', workout: other },
      { kind: 'workoutSkip', plannedId: 'w3' },
    ]);

    const bad = [
      // Stored as JSON, so this one has no workoutId at all.
      { ...WORKOUT, workoutId: undefined },
      { ...WORKOUT, minutes: '45' },
      { ...WORKOUT, plannedId: 7 },
      { ...WORKOUT, day: undefined },
      { ...WORKOUT, name: null },
      { ...WORKOUT, activity: 7 },
      { ...WORKOUT, kcal: null },
      null,
    ].map((workout, i) => ({ id: `bad${i}`, kind: 'workoutDone', workout }));
    const good = { id: 'x', kind: 'workoutDone', workout: WORKOUT };
    const stored = JSON.stringify([...bad, { id: 'y', kind: 'workoutSkip' }, good]);
    expect(createOfflineQueue(memoryStorage({ 'lifeos-offline-queue': stored })).list()).toEqual([good]);
  });

  it.each([
    ['the server stumbles', async () => outcomeOf({ error: SOMETHING_WRONG })],
    [
      'the call fails',
      async (): Promise<Outcome> => {
        throw new TypeError('Failed to fetch');
      },
    ],
    ['the server gives no answer', async () => outcomeOf(undefined)],
  ])('keeps a waiting Mark done when %s, and sends it again', async (_name, fail) => {
    const storage = memoryStorage();
    const queue = createOfflineQueue(storage);
    queue.add({ kind: 'workoutDone', workout: WORKOUT });
    await queue.replay(fail);
    expect(createOfflineQueue(storage).list()).toMatchObject([{ kind: 'workoutDone', workout: WORKOUT }]);
    const sent: QueuedAction[] = [];
    await queue.replay(async (a) => {
      sent.push(a);
      return 'ok';
    });
    expect(sent).toMatchObject([{ kind: 'workoutDone', workout: WORKOUT }]);
    expect(queue.list()).toEqual([]);
  });

  it('says a planned workout is waiting while either change to it waits', () => {
    const queue = createOfflineQueue(memoryStorage());
    expect(isPending(queue.list(), 'w1')).toBe(false);
    queue.add({ kind: 'workoutDone', workout: WORKOUT });
    queue.add({ kind: 'workoutSkip', plannedId: 'w3' });
    queue.add({ kind: 'confirm', planItemId: 'p1' });
    queue.add({ kind: 'mark', weekStart: WEEK, ingredientId: 'oats', mark: { ticked: true } });
    expect(['w1', 'w3', 'p1', 'oats', 'w2', WORKOUT.workoutId].map((id) => isPending(queue.list(), id))).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it('withdraws what waits for one plan, here and in storage, and nothing else', async () => {
    const storage = memoryStorage();
    const queue = createOfflineQueue(storage);
    queue.add({ kind: 'workoutDone', workout: WORKOUT });
    queue.add({ kind: 'workoutDone', workout: { ...WORKOUT, plannedId: 'w2' } });
    queue.add({ kind: 'confirm', planItemId: 'p1' });
    const heard = vi.fn();
    queue.subscribe(heard);
    await queue.withdraw('w1');
    expect(queue.list().map(planId)).toEqual(['w2', 'p1']);
    expect(createOfflineQueue(storage).list()).toEqual(queue.list());
    expect(heard).toHaveBeenCalledTimes(1);
    await queue.withdraw('w1');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it.each<Outcome>(['ok', 'gone', 'retry'])(
    'waits for a Mark done already being sent before it is withdrawn, and never sends it again after "%s"',
    async (outcome) => {
      const queue = createOfflineQueue(memoryStorage());
      queue.add({ kind: 'workoutDone', workout: WORKOUT });
      queue.add({ kind: 'confirm', planItemId: 'p1' });
      const log: string[] = [];
      let answer: (outcome: Outcome) => void = () => {};
      const replayed = queue.replay((a) => {
        log.push(`send ${planId(a)}`);
        return planId(a) === 'w1' ? new Promise((resolve) => (answer = resolve)) : Promise.resolve('ok');
      });
      await vi.waitFor(() => expect(log).toEqual(['send w1']));

      const withdrawn = queue.withdraw('w1').then(() => log.push('undo'));
      // Gone from the list at once, but an Undo sent now could overtake it.
      expect(queue.list().map(planId)).toEqual(['p1']);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(log).toEqual(['send w1']);

      answer(outcome);
      await Promise.all([withdrawn, replayed]);
      await queue.replay(async (a) => {
        log.push(`send ${planId(a)}`);
        return 'ok';
      });
      expect([...log].sort()).toEqual(['send p1', 'send w1', 'undo']);
      expect(queue.list()).toEqual([]);
    },
  );

  it('withdraws a waiting Mark done by its workout, for when that is deleted', async () => {
    const queue = createOfflineQueue(memoryStorage());
    const other = { ...WORKOUT, workoutId: '00000000-0000-4000-8000-000000000002' };
    queue.add({ kind: 'workoutDone', workout: WORKOUT });
    queue.add({ kind: 'workoutSkip', plannedId: 'w1' });
    queue.add({ kind: 'workoutDone', workout: other });
    await queue.withdraw(WORKOUT.workoutId);
    // The plan's other changes stay: only the workout is gone.
    expect(queue.list()).toMatchObject([{ kind: 'workoutSkip' }, { kind: 'workoutDone', workout: other }]);
  });

  it('waits for a Mark done being sent before its workout is deleted', async () => {
    const queue = createOfflineQueue(memoryStorage());
    queue.add({ kind: 'workoutDone', workout: WORKOUT });
    let answer: (outcome: Outcome) => void = () => {};
    const replayed = queue.replay(() => new Promise((resolve) => (answer = resolve)));
    let withdrawn = false;
    const done = queue.withdraw(WORKOUT.workoutId).then(() => (withdrawn = true));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(withdrawn).toBe(false);
    answer('retry');
    await Promise.all([done, replayed]);
    expect(queue.list()).toEqual([]);
  });

  it('does not hold a withdrawal up for another change being sent', async () => {
    const queue = createOfflineQueue(memoryStorage(), undefined, { actionTimeoutMs: 50 });
    queue.add({ kind: 'confirm', planItemId: 'p1' });
    queue.add({ kind: 'workoutDone', workout: WORKOUT });
    let settled = false;
    const replayed = queue.replay(() => new Promise<Outcome>(() => {})).then(() => (settled = true));
    await queue.withdraw('w1');
    expect(settled).toBe(false);
    expect(queue.list().map(planId)).toEqual(['p1']);
    await replayed;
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
    expect(outcomeOf({ error: SOMETHING_WRONG })).toBe('retry');
    expect(outcomeOf(undefined)).toBe('retry');
  });
});

describe('createReplayer', () => {
  function setUp(outcomes: Record<string, Outcome>, online = true) {
    const queue = createOfflineQueue(memoryStorage());
    const sent: string[] = [];
    const refresh = vi.fn();
    const replayer = createReplayer({
      queue,
      online: () => online,
      refresh,
      send: async (a) => {
        sent.push(planId(a));
        await new Promise((resolve) => setTimeout(resolve, 1));
        return outcomes[planId(a)] ?? 'ok';
      },
    });
    return { queue, sent, refresh, replayer };
  }

  it('refreshes once after a replay that settled actions, however many screens ask', async () => {
    const { queue, sent, refresh, replayer } = setUp({ B: 'gone' });
    queue.add({ kind: 'confirm', planItemId: 'A' });
    queue.add({ kind: 'skip', planItemId: 'B' });
    await Promise.all(Array.from({ length: 30 }, () => replayer.replayNow()));
    expect(sent).toEqual(['A', 'B']);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queue.list()).toEqual([]);
  });

  it('does not refresh when the first action fails on the way', async () => {
    const { queue, sent, refresh, replayer } = setUp({ A: 'retry' });
    queue.add({ kind: 'confirm', planItemId: 'A' });
    queue.add({ kind: 'confirm', planItemId: 'B' });
    await replayer.replayNow();
    expect(sent).toEqual(['A']);
    expect(refresh).not.toHaveBeenCalled();
    expect(queue.list()).toHaveLength(2);
  });

  it('refreshes when a later action fails after an earlier one went through', async () => {
    const { queue, refresh, replayer } = setUp({ B: 'retry' });
    queue.add({ kind: 'confirm', planItemId: 'A' });
    queue.add({ kind: 'confirm', planItemId: 'B' });
    await replayer.replayNow();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(queue.list().map(planId)).toEqual(['B']);
  });

  it('does nothing offline or with an empty queue', async () => {
    const offline = setUp({}, false);
    offline.queue.add({ kind: 'confirm', planItemId: 'A' });
    await offline.replayer.replayNow();
    expect(offline.sent).toEqual([]);

    const empty = setUp({});
    await empty.replayer.replayNow();
    expect(empty.refresh).not.toHaveBeenCalled();
  });

  it('replays once the connection is back, after a pass made offline or with nothing queued', async () => {
    let online = false;
    const queue = createOfflineQueue(memoryStorage());
    const sent: string[] = [];
    const replayer = createReplayer({
      queue,
      online: () => online,
      refresh: vi.fn(),
      send: async (a) => {
        sent.push(planId(a));
        return 'ok';
      },
    });
    await replayer.replayNow();
    queue.add({ kind: 'confirm', planItemId: 'A' });
    await replayer.replayNow();
    expect(sent).toEqual([]);
    online = true;
    await replayer.replayNow();
    expect(sent).toEqual(['A']);
  });

  it('sends a change queued during a replay once that replay ends', async () => {
    const { queue, sent, replayer } = setUp({});
    queue.add({ kind: 'confirm', planItemId: 'A' });
    const first = replayer.replayNow();
    queue.add({ kind: 'confirm', planItemId: 'B' });
    replayer.replaySoon();
    await first;
    await vi.waitFor(() => expect(queue.list()).toEqual([]));
    expect(sent).toEqual(['A', 'B']);
  });
});

describe('sendOrQueueWith', () => {
  it('replays a change about 3 seconds after its direct call failed while online', async () => {
    vi.useFakeTimers();
    try {
      const queue = createOfflineQueue(memoryStorage());
      const sent: string[] = [];
      const replayer = createReplayer({
        queue,
        online: () => true,
        refresh: vi.fn(),
        send: async (a) => {
          sent.push(planId(a));
          return 'ok';
        },
      });
      const result = await sendOrQueueWith({ queue, replayer, online: () => true }, { kind: 'confirm', planItemId: 'A' }, () =>
        Promise.reject(new TypeError('Failed to fetch')),
      );
      expect(result).toBeNull();
      expect(queue.list().map(planId)).toEqual(['A']);
      await vi.advanceTimersByTimeAsync(2_900);
      expect(sent).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(sent).toEqual(['A']);
      expect(queue.list()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['undid it', 'w1'],
    ['deleted its workout', WORKOUT.workoutId],
  ])('does not queue a Mark done whose call fails only after the owner %s', async (_what, withdrawn) => {
    const queue = createOfflineQueue(memoryStorage());
    const via = { queue, replayer: { replaySoon: vi.fn() }, online: () => true };
    const change = { kind: 'workoutDone', workout: WORKOUT } as const;
    let fail: (reason: Error) => void = () => {};
    const lost = () => new Promise<object>((_, reject) => (fail = reject));

    // The server had saved it, so the row said Done and offered Undo while the call was still open.
    const first = sendOrQueueWith(via, change, lost);
    await queue.withdraw(withdrawn);
    fail(new TypeError('Failed to fetch'));
    expect(await first).toBeNull();
    expect(queue.list()).toEqual([]);

    // Marked done once more after that, it waits as usual.
    const second = sendOrQueueWith(via, change, lost);
    fail(new TypeError('Failed to fetch'));
    await second;
    expect(queue.list().map(planId)).toEqual(['w1']);
  });

  it('queues a second change to a planned workout behind the one that waits', async () => {
    const queue = createOfflineQueue(memoryStorage());
    const replayer = { replaySoon: vi.fn() };
    const direct = vi.fn(async () => ({ error: undefined }));
    queue.add({ kind: 'workoutSkip', plannedId: 'w1' });
    const via = { queue, replayer, online: () => true };
    expect(await sendOrQueueWith(via, { kind: 'workoutDone', workout: WORKOUT }, direct)).toBeNull();
    expect(direct).not.toHaveBeenCalled();
    expect(queue.list().map((a) => a.kind)).toEqual(['workoutSkip', 'workoutDone']);
    // And a Skip behind a waiting Mark done, but nothing behind a change to another plan.
    expect(await sendOrQueueWith(via, { kind: 'workoutSkip', plannedId: 'w1' }, direct)).toBeNull();
    await sendOrQueueWith(via, { kind: 'workoutSkip', plannedId: 'w2' }, direct);
    expect(direct).toHaveBeenCalledTimes(1);
    expect(queue.list()).toHaveLength(3);
  });

  it('sends directly when online with nothing waiting, and queues offline', async () => {
    const queue = createOfflineQueue(memoryStorage());
    const replayer = { replaySoon: vi.fn() };
    const direct = vi.fn(async () => ({ error: undefined }));
    expect(await sendOrQueueWith({ queue, replayer, online: () => true }, { kind: 'skip', planItemId: 'A' }, direct)).toEqual({
      error: undefined,
    });
    expect(queue.list()).toEqual([]);
    expect(await sendOrQueueWith({ queue, replayer, online: () => false }, { kind: 'skip', planItemId: 'B' }, direct)).toBeNull();
    expect(direct).toHaveBeenCalledTimes(1);
    expect(queue.list().map(planId)).toEqual(['B']);
    expect(replayer.replaySoon).toHaveBeenCalledTimes(1);
  });
});
