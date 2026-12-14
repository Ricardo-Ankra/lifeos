import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { addOtherUser, setup } from './test-helpers';
import {
  addWorkout,
  deleteWorkout,
  listWorkouts,
  NotFoundError,
  updateWorkout,
  ValidationError,
} from './workouts';

const now = new Date('2026-12-16T13:00:00Z');

describe('workouts', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  it('adds, edits and deletes a workout', async () => {
    const { id, day } = await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60 }, now);
    expect(day).toBe('2026-12-16');
    expect(await listWorkouts(db, userId, day)).toHaveLength(1);
    await updateWorkout(db, userId, id, { name: 'Long run', kcal: 800, minutes: 90, day }, now);
    const [row] = await listWorkouts(db, userId, day);
    expect(row).toMatchObject({ name: 'Long run', kcal: 800, minutes: 90 });
    await deleteWorkout(db, userId, id);
    expect(await listWorkouts(db, userId, day)).toEqual([]);
  });

  it('rejects 0 minutes, 1,441 minutes and 5,001 kcal', async () => {
    for (const w of [
      { name: 'Run', kcal: 100, minutes: 0 },
      { name: 'Run', kcal: 100, minutes: 1441 },
      { name: 'Run', kcal: 5001, minutes: 30 },
    ]) {
      await expect(addWorkout(db, userId, w, now)).rejects.toBeInstanceOf(ValidationError);
    }
  });

  it('rejects an update to a day 8 days ahead and a malformed id', async () => {
    const { id } = await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60 }, now);
    await expect(
      updateWorkout(db, userId, id, { name: 'Run', kcal: 600, minutes: 60, day: '2026-12-24' }, now),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(deleteWorkout(db, userId, 'bad')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('will not touch another user\'s workout', async () => {
    const other = await addOtherUser(db);
    const { id, day } = await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60 }, now);
    await expect(deleteWorkout(db, other, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      updateWorkout(db, other, id, { name: 'X', kcal: 1, minutes: 1, day }, now),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
