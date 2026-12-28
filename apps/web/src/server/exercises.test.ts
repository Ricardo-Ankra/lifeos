import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { earlierBest, exercise, profile } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { NotFoundError, ValidationError } from './errors';
import { addEarlierBest, deleteEarlierBest, openExercise, updateExercise } from './exercises';
import { loadExercise } from './gym-book';
import { saveGymSession } from './gym-sessions';
import { addOtherUser, setup } from './test-helpers';

const now = new Date('2026-12-16T13:00:00Z');
const DAY = '2026-12-16';

const messageOf = (p: Promise<unknown>) =>
  p.then(
    () => 'saved',
    (e) => (e instanceof ValidationError ? Object.values(e.fields)[0] : `${e}`),
  );

describe('exercises', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    await db.insert(profile).values({ userId, startWeightKg: 80 });
  });
  afterEach(closeTestDbs);

  const open = (name: string, kind: 'weighted' | 'bodyweight' = 'weighted') => openExercise(db, userId, { name, kind });
  const update = (id: string, name: string, kind: 'weighted' | 'bodyweight' = 'weighted') =>
    updateExercise(db, userId, id, { name, kind });
  const add = (id: string, over: Partial<{ weightKg: number | null; reps: number; day: string }> = {}) =>
    addEarlierBest(db, userId, id, { weightKg: 80, reps: 5, day: DAY, ...over }, now);
  const train = (id: string) =>
    saveGymSession(
      db,
      userId,
      {
        id: '00000000-0000-4000-8000-000000000100',
        name: 'Chest',
        day: DAY,
        startedAt: '2026-12-16T11:00:00.000Z',
        minutes: 60,
        hard: false,
        exercises: [{ exercise: { id, name: 'x', kind: 'weighted' }, sets: [{ weightKg: 80, reps: 5 }] }],
      },
      now,
    );
  const stored = () => db.select().from(exercise);

  it('opens one exercise per name, keeping the stored name and kind', async () => {
    const id = await open('Hip thrust');
    expect(await open(' hip thrust', 'bodyweight')).toBe(id);
    expect(await stored()).toMatchObject([{ id, name: 'Hip thrust', kind: 'weighted' }]);
  });

  it('opens one exercise when asked twice at once', async () => {
    const [a, b] = await Promise.all([open('Hip thrust'), open('hip thrust')]);
    expect(a).toBe(b);
    expect(await stored()).toHaveLength(1);
  });

  it('refuses a name or kind it cannot store', async () => {
    const id = await open('Dip');
    for (const attempt of [open, (name: string) => update(id, name)]) {
      expect(await messageOf(attempt('  '))).toBe('Enter a name for each exercise.');
      expect(await messageOf(attempt('a'.repeat(101)))).toBe('Keep exercise names to 100 characters.');
    }
    expect(await messageOf(open('Row', 'cardio' as 'weighted'))).toBe('Choose weighted or bodyweight.');
    expect(await stored()).toHaveLength(1);
  });

  it('renames, and history follows', async () => {
    const id = await open('Bench');
    await train(id);
    await update(id, ' Bench press ');
    const page = await loadExercise(db, userId, id, DAY);
    expect(page.exercise.name).toBe('Bench press');
    expect(page.sessions).toHaveLength(1);
    expect(await open('bench press')).toBe(id);
    // The same name in other capitals is not a clash with itself.
    await update(id, 'BENCH PRESS');
  });

  it('refuses a taken name, naming the exercise that has it', async () => {
    await open('Dip', 'bodyweight');
    const id = await open('Row');
    expect(await messageOf(update(id, ' dip '))).toBe('You already have an exercise called Dip.');
    expect((await stored()).map((e) => e.name).sort()).toEqual(['Dip', 'Row']);
  });

  it.each([
    ['sets', (id: string) => train(id)],
    ['earlier bests', (id: string) => add(id)],
  ])('fixes the kind once there are %s', async (_, use) => {
    const id = await open('Bench press');
    await update(id, 'Bench press', 'bodyweight');
    await update(id, 'Bench press', 'weighted');
    await use(id);
    expect(await messageOf(update(id, 'Bench press', 'bodyweight'))).toBe(
      "This exercise has sets, so its kind can't change.",
    );
    await update(id, 'Flat bench');
    expect(await stored()).toMatchObject([{ name: 'Flat bench', kind: 'weighted' }]);
  });

  it('does not count another user\'s earlier best when the kind changes', async () => {
    const other = await addOtherUser(db);
    const id = await open('Bench press');
    await db.insert(earlierBest).values({ userId: other, exerciseId: id, weightKg: 80, reps: 5, day: DAY });
    await update(id, 'Bench press', 'bodyweight');
    expect(await stored()).toMatchObject([{ kind: 'bodyweight' }]);
  });

  it('adds and deletes an earlier best, up to today', async () => {
    const id = await open('Pull-up', 'bodyweight');
    await add(id, { weightKg: null });
    const [row] = await db.select().from(earlierBest);
    expect(row).toMatchObject({ userId, exerciseId: id, weightKg: null, reps: 5, day: DAY });
    await deleteEarlierBest(db, userId, row.id);
    expect(await db.select().from(earlierBest)).toEqual([]);
  });

  it('refuses an earlier best that cannot be right', async () => {
    const id = await open('Bench press');
    expect(await messageOf(add(id, { day: '2026-12-17' }))).toBe('Choose today or an earlier day.');
    expect(await messageOf(add(id, { day: '2026-02-30' }))).toBe('Enter a valid date.');
    expect(await messageOf(add(id, { weightKg: 501 }))).toBe('Weight must be from 0 to 500 kg.');
    expect(await messageOf(add(id, { reps: 0 }))).toBe('Reps must be a whole number from 1 to 200.');
    expect(await messageOf(add(id, { weightKg: null }))).toBe('Enter a weight for Bench press.');
    expect(await db.select().from(earlierBest)).toEqual([]);
  });

  it('will not touch another user\'s rows', async () => {
    const other = await addOtherUser(db);
    const id = await open('Bench press');
    await add(id);
    const [row] = await db.select().from(earlierBest);
    const e = { name: 'Mine', kind: 'weighted' as const };
    await expect(updateExercise(db, other, id, e)).rejects.toBeInstanceOf(NotFoundError);
    await expect(addEarlierBest(db, other, id, { weightKg: 1, reps: 1, day: DAY }, now)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(deleteEarlierBest(db, other, row.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateExercise(db, userId, 'bad', e)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteEarlierBest(db, userId, 'bad')).rejects.toBeInstanceOf(NotFoundError);
    expect(await stored()).toMatchObject([{ name: 'Bench press' }]);
    expect(await db.select().from(earlierBest)).toHaveLength(1);
    // Another user may use the same name.
    expect(await openExercise(db, other, { name: 'Bench press', kind: 'weighted' })).not.toBe(id);
  });
});
