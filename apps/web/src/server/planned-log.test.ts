import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { gymSession, gymSet, manualWorkout, plannedWorkout, profile } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { weekStartOf, type Day } from '@/domain/dates';
import type { DoneWorkout, NewPlannedWorkout } from '@/domain/planned-workouts';
import { NotFoundError, ValidationError } from './errors';
import { saveGymSession } from './gym-sessions';
import { markWorkoutDone, undoWorkoutDone } from './planned-log';
import { addPlannedWorkouts, loadWeekWorkouts, removePlannedWorkout, skipPlannedWorkout } from './planned-workouts';
import { addOtherUser, setup } from './test-helpers';
import { addWorkout, deleteWorkout, listWorkouts, updateWorkout } from './workouts';

const now = new Date('2026-12-16T13:00:00Z');
const TUE = '2026-12-15';
const WED = '2026-12-16';
const THU = '2026-12-17';
const FRI = '2026-12-18';

const legs = { kind: 'gym', name: 'Legs', minutes: 60 } as const;
const hiit = { kind: 'activity', name: '', activity: 'hiit', minutes: 30 } as const;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('doing planned workouts', () => {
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
  const statuses = async (day: Day) => (await on(day)).planned.map((p) => p.status);
  const links = async (day: Day) => (await on(day)).planned.map((p) => p.done?.link ?? null);
  const sentFor = (plannedId: string, over: Partial<DoneWorkout> = {}): DoneWorkout => ({
    workoutId: id(1),
    plannedId,
    day: WED,
    name: 'HIIT',
    activity: 'hiit',
    minutes: 45,
    ...over,
  });
  const mark = (plannedId: string, over: Partial<DoneWorkout> = {}) =>
    markWorkoutDone(db, userId, sentFor(plannedId, over), now);
  const fieldsOf = (p: Promise<unknown>) =>
    p.then(
      () => 'saved',
      (e) => (e instanceof ValidationError ? e.fields : `${e}`),
    );
  const saveLegs = (over: { plannedId?: string } = {}) =>
    saveGymSession(
      db,
      userId,
      {
        id: id(100),
        name: 'Legs',
        day: WED,
        startedAt: `${WED}T11:00:00.000Z`,
        minutes: 60,
        hard: false,
        exercises: [{ exercise: { id: id(9), name: 'Dip', kind: 'bodyweight' }, sets: [{ weightKg: null, reps: 8 }] }],
        ...over,
      },
      now,
    );

  it('marks done with the figures sent, on the planned day', async () => {
    const [plannedId] = await plan(hiit, WED);
    expect(await mark(plannedId)).toEqual({ workoutId: id(1) });
    expect((await on(WED)).planned[0]).toMatchObject({
      status: 'done',
      done: { workoutId: id(1), link: 'marked', day: WED, minutes: 45, kcal: 420, isEstimate: true },
    });
    // Again, and from a second phone with its own id: still one workout.
    await mark(plannedId);
    expect(await mark(plannedId, { workoutId: id(2) })).toEqual({ workoutId: id(1) });
    expect(await listWorkouts(db, userId, WED)).toHaveLength(1);
  });

  it('keeps a typed burn', async () => {
    const [plannedId] = await plan(hiit, WED);
    await mark(plannedId, { kcal: 333 });
    expect((await on(WED)).planned[0].done).toMatchObject({ kcal: 333, isEstimate: false });
  });

  it('marks a missed one done on its own day', async () => {
    const [missed] = await db
      .insert(plannedWorkout)
      .values({ userId, day: TUE, kind: 'activity', name: 'HIIT', minutes: 30, activity: 'hiit', position: 0 })
      .returning({ id: plannedWorkout.id });
    await mark(missed.id, { day: TUE });
    expect((await on(TUE)).planned[0]).toMatchObject({ status: 'done', done: { day: TUE } });
    expect(await listWorkouts(db, userId, WED)).toEqual([]);
  });

  it('makes one workout when two phones mark it done at once', async () => {
    const [plannedId] = await plan(hiit, WED);
    const [a, b] = await Promise.all([mark(plannedId), mark(plannedId, { workoutId: id(2) })]);
    expect(b).toEqual(a);
    expect(await listWorkouts(db, userId, WED)).toHaveLength(1);
  });

  it('saves the workout without a plan once the plan has gone, once however often it is sent', async () => {
    const [gone] = await plan(hiit, WED);
    const [another] = await plan(hiit, WED);
    await removePlannedWorkout(db, userId, gone);
    // In flight together, then again later.
    const both = await Promise.all([mark(gone), mark(gone)]);
    expect([...both, await mark(gone)]).toEqual([1, 2, 3].map(() => ({ workoutId: id(1) })));
    const saved = await listWorkouts(db, userId, WED);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: id(1), minutes: 45, kcal: 420, plannedWorkoutId: null, planLink: null });
    // Another planned HIIT on the same day is not ticked off by it.
    expect((await on(WED)).planned).toMatchObject([{ id: another, status: 'planned' }]);
  });

  it('is still one workout when the plan goes after it was marked done', async () => {
    const [plannedId] = await plan(hiit, WED);
    await mark(plannedId);
    await db.delete(plannedWorkout).where(eq(plannedWorkout.id, plannedId));
    expect(await mark(plannedId)).toEqual({ workoutId: id(1) });
    expect(await listWorkouts(db, userId, WED)).toHaveLength(1);
  });

  it('takes a malformed plan id for a plan that has gone', async () => {
    await plan(hiit, WED);
    expect(await mark('not an id')).toEqual({ workoutId: id(1) });
    expect(await statuses(WED)).toEqual(['planned']);
    expect((await on(WED)).alsoDone).toMatchObject([{ id: id(1), name: 'HIIT', minutes: 45 }]);
  });

  it('ticks off a plan skipped meanwhile, and leaves it not done if the workout is then deleted', async () => {
    const [plannedId] = await plan(hiit, WED);
    await skipPlannedWorkout(db, userId, plannedId);
    await mark(plannedId);
    expect(await statuses(WED)).toEqual(['done']);
    await deleteWorkout(db, userId, id(1));
    expect((await on(WED)).planned[0]).toMatchObject({ status: 'planned', done: null });
  });

  it('keeps a planned session’s name and effort when marked done without sets', async () => {
    const [named] = await plan({ ...legs, hard: true }, WED);
    await mark(named, { name: 'Legs', activity: 'weights-hard', minutes: 60 });
    // A session named after an activity keeps its name too.
    const [yoga] = await plan({ ...legs, name: 'Yoga' }, WED);
    await mark(yoga, { workoutId: id(2), name: 'Yoga', activity: 'weights', minutes: 60 });
    expect((await on(WED)).planned.map((p) => p.done)).toMatchObject([
      { name: 'Legs', activity: 'weights-hard', kcal: 480, gymSessionId: null },
      { name: 'Yoga', activity: 'weights', kcal: 280, gymSessionId: null },
    ]);
    expect(await db.select().from(gymSession)).toEqual([]);
  });

  it('refuses a day still to come', async () => {
    const [plannedId] = await plan(hiit, THU);
    expect(await fieldsOf(mark(plannedId, { day: THU }))).toEqual({
      form: 'You can mark a workout done on its day or later.',
    });
    expect(await statuses(THU)).toEqual(['planned']);
    expect(await db.select().from(manualWorkout)).toEqual([]);
  });

  it('rolls the day over at 04:00, not at midnight', async () => {
    // 01:00 on Thursday the 17th in Johannesburg, which the app still counts as Wednesday.
    const oneAm = new Date('2026-12-16T23:00:00Z');
    const [plannedId] = await plan(hiit, THU);
    expect(await fieldsOf(markWorkoutDone(db, userId, sentFor(plannedId, { day: THU }), oneAm))).toEqual({
      form: 'You can mark a workout done on its day or later.',
    });
    expect(await db.select().from(manualWorkout)).toEqual([]);
    await markWorkoutDone(db, userId, sentFor(plannedId, { day: WED }), oneAm);
    expect(await listWorkouts(db, userId, WED)).toHaveLength(1);
  });

  // A server action receives whatever a caller sends.
  it.each([null, undefined, 'a workout', 7, []])('refuses %o in place of a workout, in plain words', async (input) => {
    expect(await fieldsOf(markWorkoutDone(db, userId, input as never, now))).toEqual({
      form: 'That could not be read. Try again.',
    });
  });

  it.each([
    [{ workoutId: 7 }, { workoutId: 'That workout has an invalid id.' }],
    [{ day: 7 }, { day: 'Enter a valid date.' }],
    [{ day: '0000-01-01' }, { day: 'Enter a valid date.' }],
    [{ name: 7 }, { name: 'Enter a name.' }],
    [{ name: null }, { name: 'Enter a name.' }],
    [{ name: 'HI\u0000IT' }, { name: 'Enter a name.' }],
    [{ activity: 0 }, { form: 'Choose an activity from the list.' }],
    [{ activity: {} }, { form: 'Choose an activity from the list.' }],
    [{ minutes: '45' }, { minutes: 'Duration must be from 1 to 1,440 minutes.' }],
    [{ kcal: null }, { kcal: 'Calories burned must be from 0 to 5,000 kcal.' }],
  ])('refuses the wrong type in %o with a plain message', async (over, fields) => {
    const [plannedId] = await plan(hiit, WED);
    expect(await fieldsOf(mark(plannedId, over as never))).toEqual(fields);
    expect(await db.select().from(manualWorkout)).toEqual([]);
  });

  it('takes a plan id of the wrong type for a plan that has gone', async () => {
    await plan(hiit, WED);
    expect(await mark(7 as never)).toEqual({ workoutId: id(1) });
    expect(await statuses(WED)).toEqual(['planned']);
    await expect(undoWorkoutDone(db, userId, {} as never)).rejects.toThrow(NotFoundError);
  });

  it.each([
    [{ minutes: 0 }, { minutes: 'Duration must be from 1 to 1,440 minutes.' }],
    [{ kcal: 5001 }, { kcal: 'Calories burned must be from 0 to 5,000 kcal.' }],
    [{ activity: 'nope' }, { form: 'Choose an activity from the list.' }],
    [{ activity: null }, { kcal: 'Enter the energy, or choose an activity to estimate it.' }],
    [{ day: 'soon' }, { day: 'Enter a valid date.' }],
    [{ workoutId: 'nope' }, { workoutId: 'That workout has an invalid id.' }],
  ])('saves nothing and ticks nothing off for %o', async (over, fields) => {
    const [plannedId] = await plan(hiit, WED);
    await skipPlannedWorkout(db, userId, plannedId);
    expect(await fieldsOf(mark(plannedId, over))).toEqual(fields);
    expect(await statuses(WED)).toEqual(['skipped']);
    expect(await db.select().from(manualWorkout)).toEqual([]);
  });

  it('undoes by deleting a marked workout', async () => {
    const [plannedId] = await plan(hiit, WED);
    await mark(plannedId);
    await undoWorkoutDone(db, userId, plannedId);
    expect(await statuses(WED)).toEqual(['planned']);
    expect(await listWorkouts(db, userId, WED)).toEqual([]);
    // Undone twice is still undone.
    await undoWorkoutDone(db, userId, plannedId);
    expect(await statuses(WED)).toEqual(['planned']);
  });

  it('undoes by unlinking a matched one, a gym session included', async () => {
    const [plannedId] = await plan(hiit, WED);
    const added = await addWorkout(db, userId, { name: '', activity: 'hiit', minutes: 30 }, now);
    const [session] = await plan(legs, WED);
    await saveLegs();
    expect(await links(WED)).toEqual(['matched', 'matched']);

    await undoWorkoutDone(db, userId, plannedId);
    await undoWorkoutDone(db, userId, session);
    expect(await statuses(WED)).toEqual(['planned', 'planned']);
    expect((await on(WED)).alsoDone).toMatchObject([{ id: added.id }, { name: 'Legs' }]);
    expect((await listWorkouts(db, userId, WED)).map((w) => w.planLink)).toEqual([null, null]);
    expect(await db.select().from(gymSet)).toHaveLength(1);
  });

  it('does not undo a started session', async () => {
    const [plannedId] = await plan(legs, WED);
    await saveLegs({ plannedId });
    expect(await fieldsOf(undoWorkoutDone(db, userId, plannedId))).toEqual({
      form: 'Delete the session from its own screen.',
    });
    expect(await links(WED)).toEqual(['started']);
    expect(await db.select().from(gymSession)).toHaveLength(1);
    expect(await db.select().from(gymSet)).toHaveLength(1);
  });

  it('has nothing to undo on a plan that has gone', async () => {
    await expect(undoWorkoutDone(db, userId, id(50))).rejects.toThrow(NotFoundError);
    await expect(undoWorkoutDone(db, userId, 'nope')).rejects.toThrow(NotFoundError);
  });

  it('ticks off a matching plan when a workout is added, one at a time', async () => {
    await plan(hiit, WED);
    await plan(hiit, WED);
    await addWorkout(db, userId, { name: '', activity: 'hiit', minutes: 30 }, now);
    expect(await links(WED)).toEqual(['matched', null]);
    await addWorkout(db, userId, { name: '', activity: 'hiit', minutes: 30 }, now);
    expect(await links(WED)).toEqual(['matched', 'matched']);
    await addWorkout(db, userId, { name: '', activity: 'hiit', minutes: 30 }, now);
    expect((await on(WED)).alsoDone).toHaveLength(1);
  });

  it('leaves plans on other days, skipped plans, and edits alone', async () => {
    const [skipped] = await plan(hiit, WED);
    await skipPlannedWorkout(db, userId, skipped);
    await plan(hiit, FRI);
    await addWorkout(db, userId, { name: '', activity: 'hiit', minutes: 30 }, now);
    expect([await statuses(WED), await statuses(FRI)]).toEqual([['skipped'], ['planned']]);

    // An edit to a matching name links nothing.
    await plan({ kind: 'other', name: 'Padel', minutes: 90, kcal: 612 }, WED);
    const run = await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60 }, now);
    await updateWorkout(db, userId, run.id, { name: 'Padel', kcal: 600, minutes: 60, day: WED }, now);
    expect(await statuses(WED)).toEqual(['skipped', 'planned']);

    // A linked workout keeps its link when it is renamed and moved.
    const padel = await addWorkout(db, userId, { name: 'padel', kcal: 600, minutes: 60 }, now);
    await updateWorkout(db, userId, padel.id, { name: 'Social', kcal: 600, minutes: 60, day: TUE }, now);
    expect((await on(WED)).planned[1]).toMatchObject({
      status: 'done',
      done: { workoutId: padel.id, link: 'matched', name: 'Social', day: TUE },
    });
  });

  it('gives nobody else’s plan away', async () => {
    const [plannedId] = await plan(hiit, WED);
    const stranger = await addOtherUser(db);
    await db.insert(profile).values({ userId: stranger, startWeightKg: 80 });

    expect(await markWorkoutDone(db, stranger, sentFor(plannedId), now)).toEqual({ workoutId: id(1) });
    await addWorkout(db, stranger, { name: '', activity: 'hiit', minutes: 30 }, now);
    const theirs = await listWorkouts(db, stranger, WED);
    expect(theirs.map((w) => w.plannedWorkoutId)).toEqual([null, null]);
    expect(await statuses(WED)).toEqual(['planned']);

    // Nor is their workout the answer to the owner's Mark done, or theirs to undo.
    expect(await fieldsOf(mark(plannedId))).toEqual({ workoutId: 'That workout has an invalid id.' });
    expect(await statuses(WED)).toEqual(['planned']);
    await mark(plannedId, { workoutId: id(2) });
    await expect(undoWorkoutDone(db, stranger, plannedId)).rejects.toThrow(NotFoundError);
    expect(await statuses(WED)).toEqual(['done']);
  });
});
