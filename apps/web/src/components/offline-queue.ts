'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { setMarkAction } from '@/app/(app)/shop/actions';
import { confirmPlanItemAction, skipPlanItemAction } from '@/app/(app)/week/actions';
import type { Day } from '@/domain/dates';

/**
 * The few changes that may be made offline: bought and already have on the Shop tab, and
 * Confirm and Skip of a planned meal. They wait in localStorage and are sent, in order, once
 * there is a connection again.
 */
export type QueuedAction =
  | { id: string; kind: 'mark'; weekStart: Day; ingredientId: string; mark: { ticked?: boolean; alreadyHave?: boolean } }
  | { id: string; kind: 'confirm' | 'skip'; planItemId: string };

/** An action as it is queued, before it has an id. */
export type NewQueuedAction =
  | Omit<Extract<QueuedAction, { kind: 'mark' }>, 'id'>
  | Omit<Extract<QueuedAction, { kind: 'confirm' | 'skip' }>, 'id'>;

/** What sending one queued action came to: done, no longer possible, or worth trying later. */
export type Outcome = 'ok' | 'gone' | 'retry';

export type OfflineQueue = {
  add(action: NewQueuedAction): QueuedAction;
  list(): QueuedAction[];
  replay(run: (a: QueuedAction) => Promise<Outcome>): Promise<void>;
  subscribe(fn: () => void): () => void;
};

const QUEUE_KEY = 'lifeos-offline-queue';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isFlag = (v: unknown) => v === undefined || typeof v === 'boolean';

/** Only well-formed actions are kept from storage; anything else is dropped. */
function isQueuedAction(v: unknown): v is QueuedAction {
  if (!isRecord(v) || typeof v.id !== 'string') return false;
  if (v.kind === 'confirm' || v.kind === 'skip') return typeof v.planItemId === 'string';
  if (v.kind !== 'mark') return false;
  return (
    typeof v.weekStart === 'string' &&
    typeof v.ingredientId === 'string' &&
    isRecord(v.mark) &&
    isFlag(v.mark.ticked) &&
    isFlag(v.mark.alreadyHave)
  );
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const sameLine = (a: QueuedAction, weekStart: Day, ingredientId: string) =>
  a.kind === 'mark' && a.weekStart === weekStart && a.ingredientId === ingredientId;

/**
 * A queue kept in `storage` under `key`. The list in memory is the truth while the page runs;
 * storage is written after each change and read once, so storage that is corrupt, refuses
 * reads or is full never reaches the screen as an error.
 */
export function createOfflineQueue(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  key = QUEUE_KEY,
): OfflineQueue {
  let actions: QueuedAction[] | null = null;
  let running: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const read = (): QueuedAction[] => {
    if (actions) return actions;
    try {
      const parsed: unknown = JSON.parse(storage.getItem(key) ?? '[]');
      actions = Array.isArray(parsed) ? parsed.filter(isQueuedAction) : [];
    } catch {
      actions = [];
    }
    return actions;
  };

  const write = (next: QueuedAction[]) => {
    actions = next;
    try {
      storage.setItem(key, JSON.stringify(next));
    } catch {
      // Kept in memory for this visit; nothing more can be done about a full or blocked storage.
    }
    for (const fn of [...listeners]) fn();
  };

  const add = (action: NewQueuedAction): QueuedAction => {
    const current = read();
    if (action.kind === 'mark') {
      // Last write wins for a line: the earlier mark goes, its other flag carried into this one.
      const earlier = current.find((a) => sameLine(a, action.weekStart, action.ingredientId));
      const mark = earlier?.kind === 'mark' ? { ...earlier.mark, ...action.mark } : { ...action.mark };
      const queued: QueuedAction = { ...action, mark, id: newId() };
      write([...current.filter((a) => a !== earlier), queued]);
      return queued;
    }
    const queued: QueuedAction = { ...action, id: newId() };
    write([...current, queued]);
    return queued;
  };

  const remove = (id: string) => {
    const current = read();
    if (current.some((a) => a.id === id)) write(current.filter((a) => a.id !== id));
  };

  const replay = (run: (a: QueuedAction) => Promise<Outcome>): Promise<void> => {
    // One replay at a time: a second call while one runs waits for that one.
    if (running) return running;
    running = (async () => {
      try {
        for (;;) {
          const next = read()[0];
          if (!next) return;
          let outcome: Outcome;
          try {
            outcome = await run(next);
          } catch {
            outcome = 'retry';
          }
          if (outcome === 'retry') return;
          remove(next.id);
        }
      } finally {
        running = null;
      }
    })();
    return running;
  };

  return {
    add,
    list: read,
    replay,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

const SOMETHING_WRONG = 'Something went wrong. Try again.';

/**
 * Reads an action's result without changing its shape. No error is done; the generic error
 * means the server stumbled, so it is tried again later; any other error is a not-found or a
 * validation refusal, so the change can no longer be made and is dropped.
 */
export function outcomeOf(result: { error?: string } | undefined): Outcome {
  if (!result) return 'retry';
  if (!result.error) return 'ok';
  return result.error === SOMETHING_WRONG ? 'retry' : 'gone';
}

async function send(action: QueuedAction): Promise<Outcome> {
  switch (action.kind) {
    case 'mark':
      return outcomeOf(await setMarkAction(action.weekStart, action.ingredientId, action.mark));
    case 'confirm':
      return outcomeOf(await confirmPlanItemAction(action.planItemId));
    case 'skip':
      return outcomeOf(await skipPlanItemAction(action.planItemId));
  }
}

// One queue for the whole page, so every screen shows the same waiting changes and only one
// replay runs at a time.
let browserQueue: OfflineQueue | null = null;
const NO_ACTIONS: QueuedAction[] = [];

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

const subscribe = (fn: () => void) => theQueue().subscribe(fn);
const snapshot = () => theQueue().list();
const serverSnapshot = () => NO_ACTIONS;

/** Whether `a` already waits to change this target, so a new change must queue behind it. */
function targets(a: QueuedAction, change: NewQueuedAction): boolean {
  if (change.kind === 'mark') return sameLine(a, change.weekStart, change.ingredientId);
  return a.kind !== 'mark' && a.planItemId === change.planItemId;
}

/**
 * The offline queue for a screen. It replays on mount and whenever the connection returns,
 * then refreshes the screen so it shows what the server now holds.
 */
export function useOfflineQueue() {
  const router = useRouter();
  const actions = useSyncExternalStore(subscribe, snapshot, serverSnapshot);

  const replay = useCallback(async () => {
    if (!navigator.onLine) return;
    const queue = theQueue();
    if (queue.list().length === 0) return;
    await queue.replay(send);
    router.refresh();
  }, [router]);

  useEffect(() => {
    const onOnline = () => void replay();
    onOnline();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [replay]);

  /** Whether a change to this ingredient or planned meal is waiting to sync. */
  const pending = useCallback(
    (id: string) => actions.some((a) => (a.kind === 'mark' ? a.ingredientId === id : a.planItemId === id)),
    [actions],
  );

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
    async <R extends { error?: string }>(change: NewQueuedAction, direct: () => Promise<R>): Promise<R | null> => {
      const queue = theQueue();
      if (!navigator.onLine || queue.list().some((a) => targets(a, change))) {
        queue.add(change);
        void replay();
        return null;
      }
      try {
        return await direct();
      } catch {
        queue.add(change);
        return null;
      }
    },
    [replay],
  );

  return { pending, queuedMark, sendOrQueue };
}
