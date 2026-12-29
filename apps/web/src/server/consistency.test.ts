import { asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { profile, weeklyNumber } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { loadTrainingRecord, setWeeklyNumber } from './consistency';
import { ValidationError } from './errors';
import { saveGymSession } from './gym-sessions';
import { markWorkoutDone } from './planned-log';
import { addPlannedWorkouts } from './planned-workouts';
import { addOtherUser, setup } from './test-helpers';
import { addWorkout } from './workouts';

const now = new Date('2026-12-16T13:00:00Z');
const nextWeek = new Date('2026-12-21T13:00:00Z');
const WED = '2026-12-16';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('consistency', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    await db.insert(profile).values({ userId, startWeightKg: 80 });
  });
  afterEach(closeTestDbs);

  const rows = () =>
    db
      .select({ weekStart: weeklyNumber.weekStart, perWeek: weeklyNumber.perWeek })
      .from(weeklyNumber)
      .where(eq(weeklyNumber.userId, userId))
      .orderBy(asc(weeklyNumber.weekStart));

  it('keeps one number a week, the last one set', async () => {
    await setWeeklyNumber(db, userId, 4, now);
    expect(await rows()).toEqual([{ weekStart: '2026-12-14', perWeek: 4 }]);
    await setWeeklyNumber(db, userId, 3, now);
    expect(await rows()).toEqual([{ weekStart: '2026-12-14', perWeek: 3 }]);
    await setWeeklyNumber(db, userId, 5, nextWeek);
    expect(await rows()).toEqual([
      { weekStart: '2026-12-14', perWeek: 3 },
      { weekStart: '2026-12-21', perWeek: 5 },
    ]);
  });

  it('takes the week of the day that rolls over at 04:00', async () => {
    // 03:00 on Monday 21 Dec in Johannesburg is still Sunday 20 Dec.
    await setWeeklyNumber(db, userId, 2, new Date('2026-12-21T01:00:00Z'));
    expect(await rows()).toEqual([{ weekStart: '2026-12-14', perWeek: 2 }]);
  });

  it('saves a removed number as null', async () => {
    await setWeeklyNumber(db, userId, 4, now);
    await setWeeklyNumber(db, userId, null, now);
    expect(await rows()).toEqual([{ weekStart: '2026-12-14', perWeek: null }]);
  });

  it.each([0, 15, 2.5, Number.NaN])('refuses %s', async (perWeek) => {
    const error = await setWeeklyNumber(db, userId, perWeek, now).catch((e) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.fields).toEqual({ perWeek: 'Choose a whole number from 1 to 14.' });
    expect(await rows()).toEqual([]);
  });

  it('gives an entry for every logged workout, and nothing of another user’s', async () => {
    await addWorkout(db, userId, { name: 'Walk', kcal: 100, minutes: 20, day: '2026-12-15' }, now);
    await saveGymSession(
      db,
      userId,
      {
        id: id(9),
        name: 'Legs',
        day: WED,
        startedAt: `${WED}T11:00:00.000Z`,
        minutes: 60,
        hard: false,
        exercises: [{ exercise: { id: id(1), name: 'Dip', kind: 'bodyweight' }, sets: [{ weightKg: null, reps: 8 }] }],
      },
      now,
    );
    const [plannedId] = await addPlannedWorkouts(
      db,
      userId,
      { kind: 'activity', name: '', activity: 'hiit', minutes: 30, days: [WED] },
      now,
    );
    await markWorkoutDone(db, userId, { workoutId: id(2), plannedId, day: WED, name: 'HIIT', activity: 'hiit', minutes: 30 }, now);

    const other = await addOtherUser(db);
    await db.insert(profile).values({ userId: other, startWeightKg: 80 });
    await addWorkout(db, other, { name: 'Run', kcal: 300, minutes: 30 }, now);
    await setWeeklyNumber(db, other, 6, now);
    await setWeeklyNumber(db, userId, 2, now);

    const record = await loadTrainingRecord(db, userId);
    expect([...record.days].sort()).toEqual(['2026-12-15', WED, WED]);
    expect(record.changes).toEqual([{ weekStart: '2026-12-14', perWeek: 2 }]);
  });
});
