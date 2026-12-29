'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { setMarkAction } from '@/app/(app)/shop/actions';
import { confirmPlanItemAction, skipPlanItemAction } from '@/app/(app)/week/actions';
import { markWorkoutDoneAction, skipPlannedWorkoutAction } from '@/app/(app)/week/workout-actions';
import type { Day } from '@/domain/dates';
import type { DoneWorkout } from '@/domain/planned-workouts';
import { SOMETHING_WRONG } from '@/server/errors';

/**
 * The few changes that may be made offline: bought and already have on the Shop tab, Confirm
 * and Skip of a planned meal, and Mark done and Skip of a planned workout. They wait in
 * localStorage and are sent, in order, once there is a connection again. A waiting Mark done
 * holds the whole workout, so it can be saved even when its plan has gone.
 */
export type QueuedAction =
  | { id: string; kind: 'mark'; weekStart: Day; ingredientId: string; mark: { ticked?: boolean; alreadyHave?: boolean } }
  | { id: string; kind: 'confirm' | 'skip'; planItemId: string }
  | { id: string; kind: 'workoutDone'; workout: DoneWorkout }
  | { id: string; kind: 'workoutSkip'; plannedId: string };

/** An action as it is queued, before it has an id. */
export type NewQueuedAction =
  | Omit<Extract<QueuedAction, { kind: 'mark' }>, 'id'>
  | Omit<Extract<QueuedAction, { kind: 'confirm' | 'skip' }>, 'id'>
  | Omit<Extract<QueuedAction, { kind: 'workoutDone' }>, 'id'>
  | Omit<Extract<QueuedAction, { kind: 'workoutSkip' }>, 'id'>;

/** What sending one queued action came to: done, no longer possible, or worth trying later. */
export type Outcome = 'ok' | 'gone' | 'retry';

export type OfflineQueue = {
  add(action: NewQueuedAction): QueuedAction;
  list(): QueuedAction[];
  /**
   * Drops every change that waits for this target, or the Mark done that would add this workout, before an
   * Undo or a delete of what the server already has: sent again after that, a Mark done whose answer was
   * lost would do it over. One being sent right now cannot be called back, so this settles only once it has
   * been answered or given up on. Send the Undo or the delete after that.
   */
  withdraw(id: string): Promise<void>;
  /** How often this change was withdrawn, so a call open since before then is not queued when it fails. */
  withdrawals(change: NewQueuedAction): number;
  replay(run: (a: QueuedAction) => Promise<Outcome>): Promise<void>;
  subscribe(fn: () => void): () => void;
  /** Reads storage again, for a change another tab made; subscribers hear of any difference. */
  reload(): void;
};

const QUEUE_KEY = 'lifeos-offline-queue';
/** How long one replayed action may take before it counts as a retry. */
const ACTION_TIMEOUT_MS = 30_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isFlag = (v: unknown) => v === undefined || typeof v === 'boolean';

function isDoneWorkout(v: unknown): v is DoneWorkout {
  return (
    isRecord(v) &&
    typeof v.workoutId === 'string' &&
    typeof v.plannedId === 'string' &&
    typeof v.day === 'string' &&
    typeof v.name === 'string' &&
    (v.activity === null || typeof v.activity === 'string') &&
    typeof v.minutes === 'number' &&
    (v.kcal === undefined || typeof v.kcal === 'number')
  );
}

/** Only well-formed actions are kept from storage; anything else is dropped. */
function isQueuedAction(v: unknown): v is QueuedAction {
  if (!isRecord(v) || typeof v.id !== 'string') return false;
  if (v.kind === 'confirm' || v.kind === 'skip') return typeof v.planItemId === 'string';
  if (v.kind === 'workoutDone') return isDoneWorkout(v.workout);
  if (v.kind === 'workoutSkip') return typeof v.plannedId === 'string';
  if (v.kind !== 'mark') return false;
  return (
    typeof v.weekStart === 'string' &&
    typeof v.ingredientId === 'string' &&
    isRecord(v.mark) &&
    isFlag(v.mark.ticked) &&
    isFlag(v.mark.alreadyHave)
  );
}

function parse(raw: string | null): QueuedAction[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isQueuedAction) : [];
  } catch {
    return [];
  }
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const sameLine = (a: QueuedAction, weekStart: Day, ingredientId: string) =>
  a.kind === 'mark' && a.weekStart === weekStart && a.ingredientId === ingredientId;

/** What an action changes: a shopping line's ingredient, a planned meal or a planned workout. */
function targetOf(a: NewQueuedAction): string {
  switch (a.kind) {
    case 'mark':
      return a.ingredientId;
    case 'confirm':
    case 'skip':
      return a.planItemId;
    case 'workoutDone':
      return a.workout.plannedId;
    case 'workoutSkip':
      return a.plannedId;
  }
}

/** What a change can be withdrawn by: what it changes, or the workout it would add. */
const idsOf = (a: NewQueuedAction): string[] =>
  a.kind === 'workoutDone' ? [targetOf(a), a.workout.workoutId] : [targetOf(a)];

/** Whether a change to this ingredient, planned meal or planned workout is among those waiting. */
export function isPending(actions: QueuedAction[], id: string): boolean {
  return actions.some((a) => targetOf(a) === id);
}

/** What `run` comes to, or `otherwise` when it throws or has not settled within `ms`. */
export function settleWithin<T>(ms: number, run: () => Promise<T>, otherwise: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(otherwise), ms);
    Promise.resolve()
      .then(run)
      .then(
        (result) => resolve(result),
        () => resolve(otherwise),
      )
      .finally(() => clearTimeout(timer));
  });
}

/**
 * A queue kept in `storage` under `key`. Storage is read again before each add and each step
 * of a replay, so two tabs (the installed app and a browser tab) share one queue. While the
 * storage works it is the truth; once it refuses a read or a write, the list in memory is, so
 * storage that is corrupt, blocked or full never reaches the screen as an error. The list
 * keeps its identity until its contents change.
 */
export function createOfflineQueue(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  key = QUEUE_KEY,
  { actionTimeoutMs = ACTION_TIMEOUT_MS }: { actionTimeoutMs?: number } = {},
): OfflineQueue {
  let actions: QueuedAction[] | null = null;
  // The stored text last read or written, so an unchanged storage keeps the same list.
  let lastRaw: string | null = null;
  let storageWorks = true;
  let running: Promise<void> | null = null;
  let sending: { action: QueuedAction; settled: Promise<unknown> } | null = null;
  const withdrawn = new Map<string, number>();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const fn of [...listeners]) fn();
  };

  /** Brings the list up to date with storage; true when it changed. */
  const load = (): boolean => {
    if (actions && !storageWorks) return false;
    let raw: string | null;
    try {
      raw = storage.getItem(key);
    } catch {
      storageWorks = false;
      if (actions) return false;
      actions = [];
      return true;
    }
    if (actions && raw === lastRaw) return false;
    lastRaw = raw;
    actions = parse(raw);
    return true;
  };

  const current = (): QueuedAction[] => {
    load();
    return actions ?? [];
  };

  const write = (next: QueuedAction[]) => {
    actions = next;
    if (storageWorks) {
      try {
        const raw = JSON.stringify(next);
        storage.setItem(key, raw);
        lastRaw = raw;
      } catch {
        // Kept in memory for this visit; nothing more can be done about a full or blocked storage.
        storageWorks = false;
      }
    }
    notify();
  };

  const add = (action: NewQueuedAction): QueuedAction => {
    const now = current();
    if (action.kind === 'mark') {
      // Last write wins for a line: the earlier mark goes, its other flag carried into this one.
      const earlier = now.find((a) => sameLine(a, action.weekStart, action.ingredientId));
      const mark = earlier?.kind === 'mark' ? { ...earlier.mark, ...action.mark } : { ...action.mark };
      const queued: QueuedAction = { ...action, mark, id: newId() };
      write([...now.filter((a) => a !== earlier), queued]);
      return queued;
    }
    const queued: QueuedAction = { ...action, id: newId() };
    write([...now, queued]);
    return queued;
  };

  const remove = (id: string) => {
    const now = current();
    if (now.some((a) => a.id === id)) write(now.filter((a) => a.id !== id));
  };

  const withdrawals = (change: NewQueuedAction) =>
    idsOf(change).reduce((count, id) => count + (withdrawn.get(id) ?? 0), 0);

  const withdraw = async (id: string): Promise<void> => {
    withdrawn.set(id, (withdrawn.get(id) ?? 0) + 1);
    const now = current();
    const kept = now.filter((a) => !idsOf(a).includes(id));
    if (kept.length < now.length) write(kept);
    if (sending && idsOf(sending.action).includes(id)) await sending.settled;
  };

  const reload = () => {
    if (load()) notify();
  };

  const replay = (run: (a: QueuedAction) => Promise<Outcome>): Promise<void> => {
    // One replay at a time: a second call while one runs waits for that one.
    if (running) return running;
    const steps = async () => {
      for (;;) {
        // Read again each step: another tab may have sent or replaced the next action.
        reload();
        const next = actions?.[0];
        if (!next) return;
        const settled = settleWithin<Outcome>(actionTimeoutMs, () => run(next), 'retry');
        sending = { action: next, settled };
        const outcome = await settled;
        sending = null;
        if (outcome === 'retry') return;
        remove(next.id);
      }
    };
    // Cleared in a finally that runs after the assignment, even when the steps end at once
    // (a try/finally inside the async function would clear it before it was set).
    const current = steps().finally(() => {
      running = null;
    });
    running = current;
    return current;
  };

  return {
    add,
    list() {
      if (!actions) load();
      return actions ?? [];
    },
    withdraw,
    withdrawals,
    replay,
    reload,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/**
 * Reads an action's result without changing its shape. No error is done; the generic
 * SOMETHING_WRONG means the server stumbled, so it is tried again later; any other error is
 * a not-found or a validation refusal, so the change can no longer be made and is dropped.
 */
export function outcomeOf(result: { error?: string } | undefined): Outcome {
  if (!result) return 'retry';
  if (!result.error) return 'ok';
  return result.error === SOMETHING_WRONG ? 'retry' : 'gone';
}

/**
 * Runs replays for a page: one at a time however many screens ask, and one refresh after a
 * replay that settled at least one action, so the screen shows what the server now holds.
 * A replay that settled nothing (the first action failed on the way) does not refresh, so a
 * server that cannot be reached never sets off a reload loop.
 */
export function createReplayer({
  queue,
  send,
  online,
  refresh,
}: {
  queue: OfflineQueue;
  send: (a: QueuedAction) => Promise<Outcome>;
  online: () => boolean;
  refresh: () => void;
}) {
  let driving: Promise<void> | null = null;
  let again = false;

  const replayNow = (): Promise<void> => {
    if (driving) return driving;
    const pass = async () => {
      if (!online()) return;
      queue.reload();
      if (queue.list().length === 0) return;
      let settled = 0;
      await queue.replay(async (a) => {
        const outcome = await send(a);
        if (outcome !== 'retry') settled++;
        return outcome;
      });
      if (settled > 0) refresh();
    };
    // As in the queue's replay: cleared only after it has been set, even when the pass ends at once.
    const current = pass().finally(() => {
      driving = null;
      if (again) {
        again = false;
        void replayNow();
      }
    });
    driving = current;
    return current;
  };

  /** For a change just queued: replays now, or once more after the replay in flight. */
  const replaySoon = () => {
    if (driving) again = true;
    else void replayNow();
  };

  return { replayNow, replaySoon };
}

/** How long after a failed direct call, while the browser says it is online, its queued change is replayed. */
export const RETRY_AFTER_FAILURE_MS = 3_000;

/** Whether `a` already waits to change this target, so a new change must queue behind it. */
function targets(a: QueuedAction, change: NewQueuedAction): boolean {
  // A shopping line belongs to its week; every other target is one row.
  if (change.kind === 'mark') return sameLine(a, change.weekStart, change.ingredientId);
  return targetOf(a) === targetOf(change);
}

/**
 * Sends a change now, or queues it when there is no connection, when the call fails on the way,
 * or when an earlier change to the same target is still waiting. Null means queued, or taken
 * back while the call was still open. A change queued after a failed call is replayed a few seconds
 * later, not only on the next page load.
 */
export async function sendOrQueueWith<R>(
  { queue, replayer, online }: { queue: OfflineQueue; replayer: { replaySoon(): void }; online: () => boolean },
  change: NewQueuedAction,
  direct: () => Promise<R>,
): Promise<R | null> {
  if (!online() || queue.list().some((a) => targets(a, change))) {
    queue.add(change);
    replayer.replaySoon();
    return null;
  }
  const before = queue.withdrawals(change);
  try {
    return await direct();
  } catch {
    // The owner has undone or deleted it since, so the server had it and only the answer was lost.
    if (queue.withdrawals(change) !== before) return null;
    queue.add(change);
    setTimeout(() => replayer.replaySoon(), RETRY_AFTER_FAILURE_MS);
    return null;
  }
}

async function send(action: QueuedAction): Promise<Outcome> {
  switch (action.kind) {
    case 'mark':
      return outcomeOf(await setMarkAction(action.weekStart, action.ingredientId, action.mark));
    case 'confirm':
      return outcomeOf(await confirmPlanItemAction(action.planItemId));
    case 'skip':
      return outcomeOf(await skipPlanItemAction(action.planItemId));
    case 'workoutDone':
      return outcomeOf(await markWorkoutDoneAction(action.workout));
    case 'workoutSkip':
      return outcomeOf(await skipPlannedWorkoutAction(action.plannedId));
  }
}

// One queue and one replayer for the whole page, so every screen shows the same waiting
// changes, and one replay and one refresh follow the connection's return.
const NO_ACTIONS: QueuedAction[] = [];
let browserQueue: OfflineQueue | null = null;
let browserReplayer: ReturnType<typeof createReplayer> | null = null;
let refreshPage: (() => void) | null = null;
let listening = false;

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const items = new Map<string, string>();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) };
}

function theQueue(): OfflineQueue {
  if (!browserQueue) {
    let storage: Pick<Storage, 'getItem' | 'setItem'>;
    try {
      storage = window.localStorage;
    } catch {
      // Storage switched off: the queue still works until the page is closed.
      storage = memoryStorage();
    }
    browserQueue = createOfflineQueue(storage);
  }
  return browserQueue;
}

function theReplayer() {
  browserReplayer ??= createReplayer({
    queue: theQueue(),
    send,
    online: () => navigator.onLine,
    refresh: () => refreshPage?.(),
  });
  return browserReplayer;
}

/** The page's own listeners, added once: the connection returning, and another tab's change. */
function listenOnce() {
  if (listening) return;
  listening = true;
  window.addEventListener('online', () => void theReplayer().replayNow());
  window.addEventListener('storage', (e) => {
    if (e.key === QUEUE_KEY || e.key === null) theQueue().reload();
  });
}

const subscribe = (fn: () => void) => theQueue().subscribe(fn);
const snapshot = () => theQueue().list();
const serverSnapshot = () => NO_ACTIONS;

/**
 * The offline queue for a screen. The page replays on mount and whenever the connection
 * returns; however many screens use this, one replay runs and one refresh follows it.
 */
export function useOfflineQueue() {
  const router = useRouter();
  const actions = useSyncExternalStore(subscribe, snapshot, serverSnapshot);

  useEffect(() => {
    refreshPage = () => router.refresh();
    listenOnce();
    void theReplayer().replayNow();
  }, [router]);

  /** Whether a change to this ingredient, planned meal or planned workout is waiting to sync. */
  const pending = useCallback((id: string) => isPending(actions, id), [actions]);

  /** The bought and already have flags waiting for one line of one week, or null. */
  const queuedMark = useCallback(
    (weekStart: Day, ingredientId: string) => {
      const found = actions.find((a) => sameLine(a, weekStart, ingredientId));
      return found?.kind === 'mark' ? found.mark : null;
    },
    [actions],
  );

  /**
   * Sends a change now, or queues it when there is no connection, when the call fails on
   * the way, or when an earlier change to the same target is still waiting. Null means queued.
   */
  const sendOrQueue = useCallback(
    <R extends { error?: string }>(change: NewQueuedAction, direct: () => Promise<R>): Promise<R | null> =>
      sendOrQueueWith({ queue: theQueue(), replayer: theReplayer(), online: () => navigator.onLine }, change, direct),
    [],
  );

  /** Before an Undo or a delete: drops what still waits, by the id of the planned workout or of the workout itself. */
  const withdraw = useCallback((id: string) => theQueue().withdraw(id), []);

  return { pending, queuedMark, sendOrQueue, withdraw };
}
