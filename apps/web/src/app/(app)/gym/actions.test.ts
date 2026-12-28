import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/db/client';
import { profile } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import type { FinishedSession } from '@/domain/gym-book';
import { SOMETHING_WRONG } from '@/server/errors';
import { setup } from '@/server/test-helpers';

const owner = vi.hoisted(() => ({ db: null as unknown, userId: '', signedIn: true }));
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock('@/auth/session', () => ({
  requireOwner: async () => {
    if (!owner.signedIn) throw new Error('NEXT_REDIRECT');
    return { userId: owner.userId };
  },
}));
vi.mock('@/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/client')>()),
  getDb: () => owner.db,
}));
vi.mock('next/cache', () => ({ revalidatePath }));
// The real functions run unless a test makes one fail.
vi.mock('@/server/gym-sessions', { spy: true });
vi.mock('@/server/gym-book', { spy: true });

import { loadGymBook } from '@/server/gym-book';
import { deleteGymSession, saveGymSession, updateGymSession } from '@/server/gym-sessions';
import { deleteGymSessionAction, sendGymSessionAction, updateGymSessionAction } from './actions';

const NOW = new Date('2026-12-16T13:00:00Z');
const DAY = '2026-12-16';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const session = (over: Partial<FinishedSession> = {}): FinishedSession => ({
  id: id(100),
  name: 'Chest',
  day: DAY,
  startedAt: '2026-12-16T11:00:00.000Z',
  minutes: 60,
  hard: false,
  exercises: [{ exercise: { id: id(1), name: 'Bench press', kind: 'weighted' }, sets: [{ weightKg: 80, reps: 5 }] }],
  ...over,
});

/** Shaped like Drizzle's query error: its message carries the query's parameters, owner text included. */
function dbError(): Error {
  const err = new Error('Failed query: insert\nparams: secret session', {
    cause: Object.assign(new Error('connection lost'), { code: '08006' }),
  });
  err.name = 'DrizzleQueryError';
  return err;
}

let log: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  const { db, userId } = await setup();
  await (db as Db).insert(profile).values({ userId, startWeightKg: 80 });
  Object.assign(owner, { db, userId, signedIn: true });
  vi.clearAllMocks();
  // Only the clock is held: the database needs its timers.
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  vi.useRealTimers();
  log.mockRestore();
  await closeTestDbs();
});

describe('sendGymSessionAction', () => {
  it('saves a session and gives back a book that holds it, stamped by the server clock', async () => {
    const result = await sendGymSessionAction(session());
    expect(result).toMatchObject({
      saved: { id: id(100), day: DAY, isEstimate: true },
      book: { upTo: DAY, starts: [{ id: id(100), name: 'Chest' }], exercises: [{ name: 'Bench press', last: { id: id(100) } }] },
      loadedAt: NOW.getTime(),
    });
    for (const path of ['/gym', '/progress']) expect(revalidatePath).toHaveBeenCalledWith(path, 'layout');
    expect(revalidatePath).toHaveBeenCalledWith('/today');
  });

  it('gives a book up to the log day, which is yesterday before 04:00', async () => {
    vi.setSystemTime(new Date('2026-12-16T22:40:00Z'));
    expect(await sendGymSessionAction(session())).toMatchObject({ book: { upTo: DAY } });
  });

  it('gives back the first message of a refusal', async () => {
    const result = await sendGymSessionAction(session({ kcal: 9000 }));
    expect(result).toEqual({ refused: 'Calories burned must be from 0 to 5,000 kcal.' });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('reads minutes that were never a number as a refusal, not a failure', async () => {
    expect(await sendGymSessionAction(session({ minutes: Number.NaN }))).toEqual({
      refused: 'Duration must be from 1 to 1,440 minutes.',
    });
  });

  it('asks to try again after a database error, and logs no owner text', async () => {
    vi.mocked(saveGymSession).mockRejectedValueOnce(dbError());
    expect(await sendGymSessionAction(session())).toEqual({ error: SOMETHING_WRONG });
    expect(log.mock.calls).toEqual([['Saving a gym session failed: DrizzleQueryError (08006)']]);
  });

  it('answers a second try the same way when the first was saved but its book could not be read', async () => {
    vi.mocked(loadGymBook).mockRejectedValueOnce(dbError());
    expect(await sendGymSessionAction(session())).toEqual({ error: SOMETHING_WRONG });
    const again = await sendGymSessionAction(session());
    expect(again).toMatchObject({ saved: { id: id(100) }, book: { starts: [{ id: id(100) }] } });
  });

  it('lets the redirect of a signed-out visit through', async () => {
    owner.signedIn = false;
    await expect(sendGymSessionAction(session())).rejects.toThrow('NEXT_REDIRECT');
    expect(saveGymSession).not.toHaveBeenCalled();
  });
});

describe('updateGymSessionAction', () => {
  it('saves the change and gives back the new book', async () => {
    await sendGymSessionAction(session());
    const result = await updateGymSessionAction(session({ name: 'Push', kcal: 250 }));
    expect(result).toMatchObject({
      saved: { kcal: 250, isEstimate: false },
      book: { starts: [{ name: 'Push' }] },
      loadedAt: NOW.getTime(),
    });
  });

  it('says so when the session was deleted elsewhere', async () => {
    expect(await updateGymSessionAction(session())).toEqual({ refused: 'That session no longer exists.' });
  });

  it('gives back a refusal, or asks to try again', async () => {
    expect(await updateGymSessionAction(session({ exercises: [] }))).toEqual({ refused: 'Tick at least one set.' });
    vi.mocked(updateGymSession).mockRejectedValueOnce(dbError());
    expect(await updateGymSessionAction(session())).toEqual({ error: SOMETHING_WRONG });
  });
});

describe('deleteGymSessionAction', () => {
  it('deletes the session and gives back a book without it', async () => {
    await sendGymSessionAction(session());
    const result = await deleteGymSessionAction(id(100));
    expect(result).toMatchObject({ book: { starts: [], exercises: [{ last: null }] }, loadedAt: NOW.getTime() });
  });

  it('reads one already gone as done', async () => {
    expect(await deleteGymSessionAction(id(100))).toMatchObject({ book: { starts: [] } });
  });

  it('asks to try again after a database error', async () => {
    vi.mocked(deleteGymSession).mockRejectedValueOnce(dbError());
    expect(await deleteGymSessionAction(id(100))).toEqual({ error: SOMETHING_WRONG });
  });
});
