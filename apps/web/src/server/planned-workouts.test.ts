import { eq, gte } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { manualWorkout, plannedWorkout, profile } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { weekStartOf, type Day } from '@/domain/dates';
import type { FinishedSession } from '@/domain/gym-book';
import { lastPlanDay, type NewPlannedWorkout } from '@/domain/planned-workouts';
import { NotFoundError, ValidationError } from './errors';
import { saveGymSession } from './gym-sessions';
import {
  addPlannedWorkouts,
  canCopyWorkouts,
  changePlannedWorkout,
  copyLastWeekWorkouts,
  listPastSessions,
  loadWeekWorkouts,
  removePlannedWorkout,
  skipPlannedWorkout,
  unskipPlannedWorkout,
} from './planned-workouts';
import { addOtherUser, setup } from './test-helpers';
import { upsertWeighIn } from './weigh-ins';
import { addWorkout, deleteWorkout } from './workouts';

const now = new Date('2026-12-16T13:00:00Z');
const WED = '2026-12-16';
const THU = '2026-12-17';
const FRI = '2026-12-18';
const LAST_MON = '2026-12-07';
const WEEK = '2026-12-14';

const legs = { kind: 'gym', name: 'Legs', minutes: 60 } as const;
const hiit = { kind: 'activity', name: '', activity: 'hiit', minutes: 30 } as const;
const DONE = 'This workout is already done.';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('planned workouts', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    await db.insert(profile).values({ userId, startWeightKg: 80 });
  });
  afterEach(closeTestDbs);

  const plan = (input: Omit<NewPlannedWorkout, 'days'>, ...days: Day[]) =>
    addPlannedWorkouts(db, userId, { ...input, days }, now);
  const on = async (day: Day) => (await loadWeekWorkouts(db, userId, weekStartOf(day))).find((d) => d.day === day)!;
  const change = (planId: string, input: { day: Day; minutes: number; kcal?: number }) =>
    changePlannedWorkout(db, userId, planId, input, now);
  const messageOf = (p: Promise<unknown>) =>
    p.then(
      () => 'saved',
      (e) => (e instanceof ValidationError ? Object.values(e.fields)[0] : `${e}`),
    );
  const addSession = (over: Partial<FinishedSession> & { id: string }) =>
    saveGymSession(
      db,
      userId,
      {
        name: 'Legs',
        day: WED,
        startedAt: `${over.day ?? WED}T11:00:00.000Z`,
        minutes: 60,
        hard: false,
        exercises: [
          { exercise: { id: id(1), name: 'Dip', kind: 'bodyweight' }, sets: [{ weightKg: null, reps: 8 }] },
        ],
        ...over,
      },
      now,
    );
  const insertPlan = async (over: Partial<typeof plannedWorkout.$inferInsert> = {}) => {
    const [row] = await db
      .insert(plannedWorkout)
      .values({ userId, day: LAST_MON, kind: 'gym', name: 'Legs', minutes: 60, activity: 'weights', position: 0, ...over })
      .returning({ id: plannedWorkout.id });
    return row.id;
  };
  const link = async (planId: string, over: Partial<typeof manualWorkout.$inferInsert> = {}) => {
    const [row] = await db
      .insert(manualWorkout)
      .values({ userId, day: THU, name: 'Legs', minutes: 65, kcal: 410, plannedWorkoutId: planId, planLink: 'marked', ...over })
      .returning({ id: manualWorkout.id });
    return row.id;
  };

  it('plans one workout on several days, with its burn estimated', async () => {
    expect(await plan(legs, WED, FRI)).toHaveLength(2);
    await plan({ ...legs, name: 'Legs hard', hard: true }, FRI);
    await plan(hiit, FRI);
    await plan({ kind: 'other', name: 'Padel', minutes: 90, kcal: 612 }, FRI);
    expect((await on(FRI)).planned.map((p) => [p.name, p.activity, p.kcal, p.isEstimate, p.status])).toEqual([
      ['Legs', 'weights', 280, true, 'planned'],
      ['Legs hard', 'weights-hard', 480, true, 'planned'],
      ['HIIT', 'hiit', 280, true, 'planned'],
      ['Padel', null, 612, false, 'planned'],
    ]);
    expect((await on(WED)).planned).toHaveLength(1);
  });

  it('keeps a gym session named after an activity under its own name', async () => {
    await plan({ ...legs, name: 'Yoga' }, FRI);
    expect((await on(FRI)).planned[0]).toMatchObject({ name: 'Yoga', activity: 'weights' });
  });

  it('estimates again for the weight on the day, and leaves a typed burn', async () => {
    await plan(legs, WED);
    await plan({ ...legs, kcal: 300 }, WED);
    expect((await on(WED)).planned.map((p) => [p.kcal, p.weightKg])).toEqual([
      [280, 80],
      [300, 80],
    ]);
    await upsertWeighIn(db, userId, WED, 100, now);
    expect((await on(WED)).planned.map((p) => p.kcal)).toEqual([350, 300]);
  });

  it('has no estimate to show when no weight is known', async () => {
    await insertPlan({ day: WED });
    await db.delete(profile).where(eq(profile.userId, userId));
    expect((await on(WED)).planned[0]).toMatchObject({ kcal: null, isEstimate: true, weightKg: null });
  });

  it.each([
    [legs, ['2026-12-15'], 'Choose today or a later day.'],
    [legs, ['2027-02-15'], 'You can plan up to 8 weeks back or ahead.'],
    [legs, [], 'Choose from 1 to 7 days.'],
    [{ ...legs, name: ' ' }, [FRI], 'Enter a name.'],
    [{ ...legs, minutes: 0 }, [FRI], 'Duration must be from 1 to 1,440 minutes.'],
    [{ ...hiit, activity: 'nope' }, [FRI], 'Choose an activity from the list.'],
    [{ ...hiit, activity: undefined, name: 'Padel', kcal: 100 }, [FRI], 'Choose an activity from the list.'],
    [{ kind: 'other', name: 'Padel', minutes: 90 } as const, [FRI], 'Enter the energy, or choose an activity to estimate it.'],
  ])('refuses %o on %o', async (input, days, message) => {
    expect(await messageOf(plan(input, ...days))).toBe(message);
    expect(await db.select().from(plannedWorkout)).toEqual([]);
  });

  it('accepts the last Sunday of the eighth week ahead', async () => {
    expect(lastPlanDay(WED)).toBe('2027-02-14');
    expect(await plan(legs, '2027-02-14')).toHaveLength(1);
  });

  it('plans a day named twice only once', async () => {
    expect(await plan(legs, FRI, FRI)).toHaveLength(1);
    expect((await on(FRI)).planned).toHaveLength(1);
  });

  it('keeps its place in the day when only the minutes change', async () => {
    const [first] = await plan(legs, FRI);
    await plan(hiit, FRI);
    await change(first, { day: FRI, minutes: 90 });
    expect((await on(FRI)).planned.map((p) => [p.name, p.minutes])).toEqual([
      ['Legs', 90],
      ['HIIT', 30],
    ]);
  });

  it('changes the day, the minutes and the burn', async () => {
    const moved = await insertPlan();
    await plan(hiit, FRI);
    await change(moved, { day: FRI, minutes: 90 });
    expect((await on(LAST_MON)).planned).toEqual([]);
    expect((await on(FRI)).planned.map((p) => p.name)).toEqual(['HIIT', 'Legs']);
    expect((await on(FRI)).planned[1]).toMatchObject({ id: moved, minutes: 90, kcal: 420, isEstimate: true });

    await change(moved, { day: FRI, minutes: 90, kcal: 500 });
    expect((await on(FRI)).planned[1]).toMatchObject({ kcal: 500, isEstimate: false });
    await change(moved, { day: FRI, minutes: 90 });
    expect((await on(FRI)).planned[1]).toMatchObject({ kcal: 420, isEstimate: true });
  });

  it('keeps a missed one on its own day, and refuses any other day gone by', async () => {
    const missed = await insertPlan();
    await change(missed, { day: LAST_MON, minutes: 45 });
    expect((await on(LAST_MON)).planned[0]).toMatchObject({ day: LAST_MON, minutes: 45 });
    expect(await messageOf(change(missed, { day: '2026-12-15', minutes: 45 }))).toBe('Choose today or a later day.');
    expect(await messageOf(change(missed, { day: '2027-02-15', minutes: 45 }))).toBe(
      'You can plan up to 8 weeks back or ahead.',
    );
    expect(await messageOf(change(missed, { day: LAST_MON, minutes: 0 }))).toBe(
      'Duration must be from 1 to 1,440 minutes.',
    );
    expect((await on(LAST_MON)).planned[0]).toMatchObject({ day: LAST_MON, minutes: 45 });
  });

  it('asks for the energy of something else when it is changed to blank', async () => {
    const [padel] = await plan({ kind: 'other', name: 'Padel', minutes: 90, kcal: 612 }, FRI);
    expect(await messageOf(change(padel, { day: FRI, minutes: 90 }))).toBe('Enter the energy.');
    expect((await on(FRI)).planned[0]).toMatchObject({ kcal: 612 });
  });

  it('skips on any day, undoes it, and removes', async () => {
    const [planned] = await plan(legs, FRI);
    await skipPlannedWorkout(db, userId, planned);
    expect((await on(FRI)).planned[0].status).toBe('skipped');
    await unskipPlannedWorkout(db, userId, planned);
    expect((await on(FRI)).planned[0].status).toBe('planned');
    await removePlannedWorkout(db, userId, planned);
    expect((await on(FRI)).planned).toEqual([]);

    const missed = await insertPlan();
    await skipPlannedWorkout(db, userId, missed);
    expect((await on(LAST_MON)).planned[0].status).toBe('skipped');
  });

  it('will not change, skip or remove one that is done', async () => {
    const [planned] = await plan(legs, FRI);
    await link(planned);
    expect(await messageOf(change(planned, { day: FRI, minutes: 90 }))).toBe(DONE);
    expect(await messageOf(skipPlannedWorkout(db, userId, planned))).toBe(DONE);
    expect(await messageOf(unskipPlannedWorkout(db, userId, planned))).toBe(DONE);
    expect(await messageOf(removePlannedWorkout(db, userId, planned))).toBe(DONE);
    const [row] = await db.select().from(plannedWorkout);
    expect(row).toMatchObject({ id: planned, day: FRI, minutes: 60, skipped: false });
  });

  it('shows the real workout once done, on the plan’s own day', async () => {
    const [planned] = await plan(legs, WED);
    const workoutId = await link(planned, { activity: 'weights' });
    const wednesday = (await on(WED)).planned[0];
    expect(wednesday).toMatchObject({ day: WED, minutes: 60, status: 'done' });
    expect(wednesday.done).toEqual({
      workoutId,
      link: 'marked',
      name: 'Legs',
      day: THU,
      minutes: 65,
      kcal: 410,
      isEstimate: false,
      activity: 'weights',
      gymSessionId: null,
      timed: false,
    });
    expect(await on(THU)).toMatchObject({ planned: [], alsoDone: [], hasWorkout: true });
  });

  it('is planned again once the workout that ticked it off is deleted', async () => {
    const [planned] = await plan(legs, FRI);
    const workoutId = await link(planned);
    expect((await on(FRI)).planned[0].status).toBe('done');
    await deleteWorkout(db, userId, workoutId);
    expect((await on(FRI)).planned[0]).toMatchObject({ id: planned, status: 'planned', done: null });
  });

  it('says which done workout is a gym session', async () => {
    const [planned] = await plan(legs, WED);
    await addSession({ id: id(100) });
    await db.update(manualWorkout).set({ plannedWorkoutId: planned, planLink: 'started' });
    expect((await on(WED)).planned[0].done).toMatchObject({ link: 'started', gymSessionId: id(100) });
    expect((await on(WED)).alsoDone).toEqual([]);
  });

  it('lists workouts with no plan, and marks the days', async () => {
    await addWorkout(db, userId, { name: '', activity: 'walk', minutes: 40 }, now);
    const [skipped] = await plan(legs, FRI);
    await skipPlannedWorkout(db, userId, skipped);
    await plan(legs, '2026-12-19');
    const week = await loadWeekWorkouts(db, userId, '2026-12-14');
    expect(week.map((d) => d.day)).toEqual([
      '2026-12-14', '2026-12-15', WED, THU, FRI, '2026-12-19', '2026-12-20',
    ]);
    expect((await on(WED)).alsoDone).toEqual([{ id: expect.any(String), name: 'Walking', minutes: 40 }]);
    expect(week.map((d) => d.hasWorkout)).toEqual([false, false, true, false, false, true, false]);
  });

  it('gives the latest session of each name, with a burn only if it was typed', async () => {
    await addSession({ id: id(100), day: '2026-12-01' });
    await addSession({ id: id(101), name: 'legs ', day: '2026-12-08', minutes: 75, hard: true, kcal: 500 });
    await addSession({ id: id(102), name: 'Push', day: '2026-12-10', minutes: 45 });
    await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60 }, now);
    expect(await listPastSessions(db, userId, WED)).toEqual([
      { name: 'Push', minutes: 45, hard: false, kcal: null },
      { name: 'legs', minutes: 75, hard: true, kcal: 500 },
    ]);
  });

  it('takes the later start of two sessions of one name on one day', async () => {
    await addSession({ id: id(100), startedAt: `${WED}T12:00:00.000Z`, minutes: 50 });
    await addSession({ id: id(101), startedAt: `${WED}T07:00:00.000Z`, minutes: 40 });
    expect(await listPastSessions(db, userId, WED)).toMatchObject([{ name: 'Legs', minutes: 50 }]);
  });

  describe('copying last week', () => {
    const REFUSED = 'This week already has workouts planned.';

    const lastWeek = async () => {
      await insertPlan();
      await insertPlan({ day: '2026-12-09', kind: 'activity', name: 'HIIT', minutes: 30, activity: 'hiit', skipped: true });
      const done = await insertPlan({ day: '2026-12-11' });
      await link(done, { day: '2026-12-11' });
      await insertPlan({ day: '2026-12-11', kind: 'other', name: 'Padel', minutes: 90, activity: null, kcal: 612, position: 1 });
      await addWorkout(db, userId, { name: '', activity: 'walk', minutes: 40 }, new Date('2026-12-11T13:00:00Z'));
      await addSession({ id: id(100), name: 'legs', day: '2026-12-14', minutes: 75, hard: true, kcal: 500 });
    };

    it('copies the plan from today on, with a gym session’s latest figures', async () => {
      await lastWeek();
      expect(await canCopyWorkouts(db, userId, WEEK, now)).toBe(true);
      expect(await copyLastWeekWorkouts(db, userId, WEEK, now)).toBe(3);
      expect((await on('2026-12-14')).planned).toEqual([]);
      expect((await on(WED)).planned).toMatchObject([
        { name: 'HIIT', minutes: 30, kcal: 280, isEstimate: true, status: 'planned' },
      ]);
      expect((await on(FRI)).planned).toMatchObject([
        {
          name: 'Legs',
          minutes: 75,
          activity: 'weights-hard',
          kcal: 500,
          isEstimate: false,
          status: 'planned',
          done: null,
        },
        { name: 'Padel', minutes: 90, kcal: 612 },
      ]);
      expect(await canCopyWorkouts(db, userId, WEEK, now)).toBe(false);
    });

    it('numbers the copies of each day in the order last week showed them', async () => {
      const shared = { day: '2026-12-11', position: 0 };
      await insertPlan({ ...shared, name: 'Second', createdAt: new Date('2026-12-02T10:00:00Z') });
      await insertPlan({ ...shared, name: 'First', createdAt: new Date('2026-12-01T10:00:00Z') });
      await insertPlan({ ...shared, name: 'Third', position: 4 });
      await insertPlan({ day: '2026-12-10', name: 'Other day', position: 2 });
      await copyLastWeekWorkouts(db, userId, WEEK, now);
      const copies = await db.select().from(plannedWorkout).where(gte(plannedWorkout.day, WEEK));
      expect(Object.fromEntries(copies.map((p) => [p.name, p.position]))).toEqual({
        First: 0,
        Second: 1,
        Third: 2,
        'Other day': 0,
      });
      expect((await on(FRI)).planned.map((p) => p.name)).toEqual(['First', 'Second', 'Third']);
    });

    it('keeps a gym plan’s own figures when no session has its name', async () => {
      await insertPlan({ day: '2026-12-11', name: 'Push', minutes: 45, kcal: 333 });
      expect(await copyLastWeekWorkouts(db, userId, WEEK, now)).toBe(1);
      expect((await on(FRI)).planned).toMatchObject([
        { name: 'Push', minutes: 45, activity: 'weights', kcal: 333, isEstimate: false },
      ]);
    });

    it('is not offered into a week gone by, or one with any planned workout, even a skipped one', async () => {
      await insertPlan({ day: '2026-11-30' });
      expect(await canCopyWorkouts(db, userId, LAST_MON, now)).toBe(false);
      expect(await copyLastWeekWorkouts(db, userId, LAST_MON, now)).toBe(0);
      expect((await on(LAST_MON)).planned).toEqual([]);

      await insertPlan({ day: '2026-12-11' });
      expect(await canCopyWorkouts(db, userId, WEEK, now)).toBe(true);
      await insertPlan({ day: '2026-12-20', skipped: true });
      expect(await canCopyWorkouts(db, userId, WEEK, now)).toBe(false);
      expect(await messageOf(copyLastWeekWorkouts(db, userId, WEEK, now))).toBe(REFUSED);
      expect((await on(FRI)).planned).toEqual([]);
    });

    it('is not offered when last week’s would all land on days gone by', async () => {
      await insertPlan();
      await insertPlan({ day: '2026-12-08' });
      expect(await canCopyWorkouts(db, userId, WEEK, now)).toBe(false);
      expect(await copyLastWeekWorkouts(db, userId, WEEK, now)).toBe(0);
      expect(await db.select().from(plannedWorkout)).toHaveLength(2);
    });

    it('refuses a week outside the planning window', async () => {
      const message = 'You can plan up to 8 weeks back or ahead.';
      expect(await messageOf(canCopyWorkouts(db, userId, '2027-02-15', now))).toBe(message);
      expect(await messageOf(copyLastWeekWorkouts(db, userId, '2027-02-15', now))).toBe(message);
    });

    it('copies only the owner’s own', async () => {
      await insertPlan({ day: '2026-12-11' });
      const other = await addOtherUser(db);
      expect(await canCopyWorkouts(db, other, WEEK, now)).toBe(false);
      expect(await copyLastWeekWorkouts(db, other, WEEK, now)).toBe(0);
      expect(await db.select().from(plannedWorkout)).toHaveLength(1);
    });

    it('copies once when asked twice at the same time', async () => {
      await lastWeek();
      const counts = await Promise.allSettled([1, 2].map(() => copyLastWeekWorkouts(db, userId, WEEK, now)));
      expect(counts.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
      expect(counts.find((c) => c.status === 'rejected')).toMatchObject({ reason: { fields: { form: REFUSED } } });
      expect((await on(FRI)).planned).toHaveLength(2);
    });
  });

  // A server action receives whatever a caller sends.
  describe('input of the wrong type', () => {
    const fieldsOf = (p: Promise<unknown>) =>
      p.then(
        () => 'saved',
        (e) => (e instanceof ValidationError ? e.fields : `${e}`),
      );
    const unreadable = { form: 'That could not be read. Try again.' };
    const add = (input: unknown) => addPlannedWorkouts(db, userId, input as never, now);

    it.each([null, undefined, 'legs', 7, []])('refuses %o in place of a plan', async (input) => {
      expect(await fieldsOf(add(input))).toEqual(unreadable);
      const [planId] = await plan(hiit, THU);
      expect(await fieldsOf(change(planId, input as never))).toEqual(unreadable);
    });

    it.each([
      [{ kind: 'nap' }, { form: 'Choose a kind of workout.' }],
      [{ kind: undefined }, { form: 'Choose a kind of workout.' }],
      [{ kind: 7 }, { form: 'Choose a kind of workout.' }],
      [{ name: 7 }, { name: 'Enter a name.' }],
      [{ name: null }, { name: 'Enter a name.' }],
      [{ name: ['Legs'] }, { name: 'Enter a name.' }],
      [{ name: 'Le\u0000gs' }, { name: 'Enter a name.' }],
      [{ hard: 'false' }, { form: 'Say whether it is a hard effort.' }],
      [{ kind: 'activity', activity: 7 }, { form: 'Choose an activity from the list.' }],
      [{ kind: 'activity', activity: 'hiit', name: 7 }, { name: 'Enter a name.' }],
      [{ minutes: '60' }, { minutes: 'Duration must be from 1 to 1,440 minutes.' }],
      [{ kcal: '300' }, { kcal: 'Calories burned must be from 0 to 5,000 kcal.' }],
      [{ days: WED }, { days: 'Choose from 1 to 7 days.' }],
      [{ days: [7] }, { days: 'Enter a valid date.' }],
    ])('plans nothing for %o', async (over, fields) => {
      expect(await fieldsOf(add({ ...legs, days: [THU], ...over }))).toEqual(fields);
      expect(await db.select().from(plannedWorkout)).toEqual([]);
    });

    it.each([
      [{ day: 7 }, { day: 'Enter a valid date.' }],
      [{ minutes: null }, { minutes: 'Duration must be from 1 to 1,440 minutes.' }],
      [{ kcal: {} }, { kcal: 'Calories burned must be from 0 to 5,000 kcal.' }],
    ])('changes nothing for %o', async (over, fields) => {
      const [planId] = await plan(hiit, THU);
      expect(await fieldsOf(change(planId, { day: THU, minutes: 30, ...over } as never))).toEqual(fields);
      expect((await on(THU)).planned[0]).toMatchObject({ minutes: 30, isEstimate: true });
    });

    it('finds no plan by an id of the wrong type, and no week by a date of one', async () => {
      for (const bad of [null, 7, {}] as never[]) {
        await expect(skipPlannedWorkout(db, userId, bad)).rejects.toThrow(NotFoundError);
        await expect(unskipPlannedWorkout(db, userId, bad)).rejects.toThrow(NotFoundError);
        await expect(removePlannedWorkout(db, userId, bad)).rejects.toThrow(NotFoundError);
        expect(await fieldsOf(copyLastWeekWorkouts(db, userId, bad, now))).toEqual({ weekStart: 'Enter a valid date.' });
      }
    });
  });

  it('keeps each owner’s plans apart', async () => {
    const [planned] = await plan(legs, FRI);
    await addSession({ id: id(100) });
    const other = await addOtherUser(db);
    const week = await loadWeekWorkouts(db, other, '2026-12-14');
    expect(week.flatMap((d) => [...d.planned, ...d.alsoDone])).toEqual([]);
    expect(await listPastSessions(db, other, WED)).toEqual([]);
    const input = { day: FRI, minutes: 90 };
    await expect(changePlannedWorkout(db, other, planned, input, now)).rejects.toThrow(NotFoundError);
    await expect(skipPlannedWorkout(db, other, planned)).rejects.toThrow(NotFoundError);
    await expect(unskipPlannedWorkout(db, other, planned)).rejects.toThrow(NotFoundError);
    await expect(removePlannedWorkout(db, other, planned)).rejects.toThrow(NotFoundError);
    await expect(removePlannedWorkout(db, userId, 'nope')).rejects.toThrow(NotFoundError);
    expect((await on(FRI)).planned).toHaveLength(1);
  });
});
