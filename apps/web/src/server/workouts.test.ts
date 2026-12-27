import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { profile, weighIn } from '@/db/schema';
import { saveGymSession } from './gym-sessions';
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

  it('says which workouts are gym sessions, and when those began', async () => {
    const session = '00000000-0000-4000-8000-000000000100';
    await saveGymSession(
      db,
      userId,
      {
        id: session,
        name: 'Chest',
        day: '2026-12-16',
        startedAt: '2026-12-16T11:00:00.000Z',
        minutes: 60,
        hard: false,
        kcal: 300,
        exercises: [
          { exercise: { id: '00000000-0000-4000-8000-000000000001', name: 'Dip', kind: 'bodyweight' }, sets: [{ weightKg: null, reps: 8 }] },
        ],
      },
      now,
    );
    await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60 }, now);
    const rows = await listWorkouts(db, userId, '2026-12-16');
    expect(rows.map((row) => [row.name, row.gymSessionId, row.startedAt])).toEqual([
      ['Chest', session, new Date('2026-12-16T11:00:00.000Z')],
      ['Run', null, null],
    ]);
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

  describe('estimates', () => {
    const only = async (day = '2026-12-16') => {
      const rows = await listWorkouts(db, userId, day);
      expect(rows).toHaveLength(1);
      return rows[0];
    };
    const fieldsOf = (p: Promise<unknown>) => p.then(() => null, (e) => (e as ValidationError).fields);
    const startAt = (startWeightKg: number) =>
      db.insert(profile).values({ userId, startWeightKg }).onConflictDoUpdate({ target: profile.userId, set: { startWeightKg } });

    it('estimates blank calories from the activity, and names the workout after it', async () => {
      await startAt(80);
      await addWorkout(db, userId, { name: '', activity: 'jog', minutes: 45 }, now);
      expect(await only()).toMatchObject({ name: 'Jogging', kcal: 450, isEstimate: true, activity: 'jog' });
    });

    it('uses the latest weigh-in on or before the workout day', async () => {
      await startAt(100);
      await db.insert(weighIn).values([
        { userId, day: '2026-12-10', weightKg: 90 },
        { userId, day: '2026-12-14', weightKg: 80 },
        { userId, day: '2026-12-16', weightKg: 60 },
      ]);
      await addWorkout(db, userId, { name: 'Run', activity: 'jog', minutes: 60, day: '2026-12-15' }, now);
      expect((await only('2026-12-15')).kcal).toBe(600);
      await addWorkout(db, userId, { name: 'Run', activity: 'jog', minutes: 60, day: '2026-12-09' }, now);
      expect((await only('2026-12-09')).kcal).toBe(750);
    });

    it('a typed figure wins and is not an estimate, 0 included', async () => {
      await startAt(80);
      const { id, day } = await addWorkout(db, userId, { name: '', activity: 'jog', kcal: 512, minutes: 45 }, now);
      expect(await only()).toMatchObject({ kcal: 512, isEstimate: false, activity: 'jog' });
      await updateWorkout(db, userId, id, { name: 'Jogging', activity: 'jog', kcal: 0, minutes: 45, day }, now);
      expect(await only()).toMatchObject({ kcal: 0, isEstimate: false });
    });

    it('an edit recalculates, and can switch between estimate and typed', async () => {
      await startAt(80);
      const { id, day } = await addWorkout(db, userId, { name: '', activity: 'jog', minutes: 45 }, now);
      await updateWorkout(db, userId, id, { name: 'Jogging', activity: 'jog', minutes: 90, day }, now);
      expect(await only()).toMatchObject({ kcal: 900, isEstimate: true });
      await updateWorkout(db, userId, id, { name: 'Jogging', kcal: 700, minutes: 90, day }, now);
      expect(await only()).toMatchObject({ kcal: 700, isEstimate: false, activity: null });
    });

    it('renames the workout with its activity, unless the owner named it', async () => {
      await startAt(80);
      const { id, day } = await addWorkout(db, userId, { name: '', activity: 'squash', minutes: 60 }, now);
      await updateWorkout(db, userId, id, { name: 'Squash', activity: 'tennis', minutes: 60, day }, now);
      expect(await only()).toMatchObject({ name: 'Tennis', activity: 'tennis' });
      await updateWorkout(db, userId, id, { name: 'Club night', activity: 'squash', minutes: 60, day }, now);
      expect((await only()).name).toBe('Club night');
    });

    it('says what is missing', async () => {
      await startAt(80);
      expect(await fieldsOf(addWorkout(db, userId, { name: '', minutes: 45 }, now))).toEqual({
        name: 'Enter a name, or choose an activity.',
        kcal: 'Enter the energy, or choose an activity to estimate it.',
      });
      expect(await fieldsOf(addWorkout(db, userId, { name: 'x', activity: 'quidditch', minutes: 45 }, now))).toEqual({
        form: 'Choose an activity from the list.',
      });
      expect(await fieldsOf(addWorkout(db, userId, { name: '', activity: 'jog', minutes: Number.NaN }, now))).toEqual({
        minutes: 'Duration must be from 1 to 1,440 minutes.',
      });
      expect(await fieldsOf(addWorkout(db, userId, { name: '', activity: 'jog', kcal: Number.NaN, minutes: 45 }, now))).toEqual({
        kcal: 'Calories burned must be from 0 to 5,000 kcal.',
      });
      expect(await fieldsOf(addWorkout(db, userId, { name: '', activity: 'jog', minutes: 600 }, now))).toEqual({
        minutes: 'That is too long to estimate. Enter the energy yourself.',
      });
      expect(await listWorkouts(db, userId, '2026-12-16')).toEqual([]);
    });

    it('asks for a weight when there is none, but takes typed calories without one', async () => {
      expect(await fieldsOf(addWorkout(db, userId, { name: '', activity: 'jog', minutes: 45 }, now))).toEqual({
        kcal: 'Add your weight in Settings to get an estimate, or enter the energy.',
      });
      await addWorkout(db, userId, { name: '', activity: 'jog', kcal: 300, minutes: 45 }, now);
      expect((await only()).kcal).toBe(300);
    });
  });
});
