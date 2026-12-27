import { emptyBook, type FinishedSession } from '@/domain/gym-book';
import { startDraft, type Draft } from './draft';

export const DAY = '2026-12-16';
export const DRAFT_KEY = 'lifeos-gym-draft';
export const WAITING_KEY = 'lifeos-gym-waiting';
export const BOOK_KEY = 'lifeos-gym-book';

/**
 * localStorage kept in a map, so a second store over the same one is the app opened again.
 * `dieAfter(n)` makes every write after the next n do nothing, as if the app had been closed there.
 */
export function phoneStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  const log: string[] = [];
  const refused = new Set<string>();
  let writesLeft = Infinity;
  const write = (what: string, key: string, run: () => void) => {
    if (refused.has(key) || refused.has('*')) throw new Error('QuotaExceededError');
    if (writesLeft-- <= 0) return;
    log.push(`${what} ${key}`);
    run();
  };
  return {
    items,
    log,
    /** Keys that refuse a write, or '*' for all of them. */
    refused,
    dieAfter: (writes: number) => void (writesLeft = writes),
    openAgain: () => void (writesLeft = Infinity),
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => write('set', key, () => items.set(key, value)),
    removeItem: (key: string) => write('remove', key, () => items.delete(key)),
  };
}

export const finished = (id: string, over: Partial<FinishedSession> = {}): FinishedSession => ({
  id,
  name: `Session ${id}`,
  day: DAY,
  startedAt: '2026-12-16T11:00:00.000Z',
  minutes: 60,
  hard: false,
  exercises: [{ exercise: { id: 'bench', name: 'Bench press', kind: 'weighted' }, sets: [{ weightKg: 80, reps: 5 }] }],
  ...over,
});

export const draftOf = (id: string, name = 'Chest'): Draft => ({
  ...startDraft({ id, now: new Date('2026-12-16T11:00:00Z'), day: DAY, live: true, book: emptyBook(DAY), copy: finished(id) }),
  name,
});
