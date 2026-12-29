import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { exercise, gymSession, gymSet, manualWorkout, plannedWorkout, profile } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import type { FinishedSession, SessionExercise } from '@/domain/gym-book';
import type { ExerciseKind, SetFigures } from '@/domain/strength';
import { NotFoundError, ValidationError } from './errors';
import { deleteGymSession, getGymSession, saveGymSession, updateGymSession } from './gym-sessions';
import { addPlannedWorkouts, loadWeekWorkouts, removePlannedWorkout, skipPlannedWorkout } from './planned-workouts';
import { addOtherUser, setup } from './test-helpers';
import { deleteWorkout, listWorkouts } from './workouts';

const now = new Date('2026-12-16T13:00:00Z');
const DAY = '2026-12-16';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const lift = (n: number, name: string, kind: ExerciseKind, ...sets: SetFigures[]): SessionExercise => ({
  exercise: { id: id(n), name, kind },
  sets,
});
const x = (weightKg: number | null, reps: number) => ({ weightKg, reps });
const bench = (...sets: SetFigures[]) => lift(1, 'Bench press', 'weighted', ...(sets.length ? sets : [x(80, 5), x(82.5, 5)]));
const pullUp = () => lift(2, 'Pull-up', 'bodyweight', x(null, 9));

const finished = (over: Partial<FinishedSession> = {}): FinishedSession => ({
  id: id(100),
  name: 'Chest',
  day: DAY,
  startedAt: '2026-12-16T11:00:00.000Z',
  minutes: 60,
  hard: false,
  exercises: [bench(), pullUp()],
  ...over,
});

describe('gym sessions', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    await db.insert(profile).values({ userId, startWeightKg: 80 });
  });
  afterEach(closeTestDbs);

  const save = (over: Partial<FinishedSession> = {}) => saveGymSession(db, userId, finished(over), now);
  const get = (session = id(100)) => getGymSession(db, userId, session);
  const stored = async () => ({
    workouts: await db.select().from(manualWorkout),
    sessions: await db.select().from(gymSession),
    sets: await db.select().from(gymSet),
    exercises: await db.select().from(exercise),
  });
  const counts = async () => Object.fromEntries(Object.entries(await stored()).map(([k, v]) => [k, v.length]));
  const messageOf = (p: Promise<unknown>) =>
    p.then(
      () => 'saved',
      (e) => (e instanceof ValidationError ? Object.values(e.fields)[0] : `${e}`),
    );

  it('saves one workout with its sets, in the order sent', async () => {
    expect(await save()).toEqual({ id: id(100), day: DAY, kcal: 280, isEstimate: true });
    const rows = await listWorkouts(db, userId, DAY);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Chest', minutes: 60, activity: 'weights', isEstimate: true, kcal: 280 });
    expect(await counts()).toEqual({ workouts: 1, sessions: 1, sets: 3, exercises: 2 });
    expect(await get()).toEqual({ ...finished(), savedKcal: 280 });
  });

  it('returns startedAt in toISOString form', async () => {
    await save({ startedAt: '2026-12-16T13:00:00+02:00' });
    expect((await get()).startedAt).toBe('2026-12-16T11:00:00.000Z');
  });

  it('uses the hard activity, and keeps a typed figure', async () => {
    expect(await save({ hard: true })).toMatchObject({ kcal: 480 });
    expect(await get()).toMatchObject({ hard: true, savedKcal: 480 });
    expect((await get()).kcal).toBeUndefined();
    expect(await save({ id: id(101), kcal: 300 })).toMatchObject({ kcal: 300, isEstimate: false });
    expect(await get(id(101))).toMatchObject({ kcal: 300, savedKcal: 300, hard: false });
  });

  it('keeps the session\'s own name, and names a blank one', async () => {
    await save({ name: 'Weights', hard: true });
    expect((await get()).name).toBe('Weights');
    await save({ id: id(101), name: '  ' });
    expect((await get(id(101))).name).toBe('Gym session');
  });

  it('saves the same session once, one after the other or at once', async () => {
    const [a, b] = await Promise.all([save(), save()]);
    expect(b).toEqual(a);
    expect(await save()).toEqual(a);
    expect(await counts()).toEqual({ workouts: 1, sessions: 1, sets: 3, exercises: 2 });
  });

  it('does not overwrite an edited session with a repeat', async () => {
    await save();
    await updateGymSession(db, userId, finished({ name: 'Edited', kcal: 123 }), now);
    expect(await save()).toEqual({ id: id(100), day: DAY, kcal: 123, isEstimate: false });
    expect((await get()).name).toBe('Edited');
  });

  it('leaves nothing behind when it fails part way', async () => {
    const exercises = [bench(), lift(3, 'Hack squat', 'weighted', x(null, 5))];
    expect(await messageOf(save({ exercises }))).toBe('Enter a weight for Hack squat.');
    expect(await counts()).toEqual({ workouts: 0, sessions: 0, sets: 0, exercises: 0 });
  });

  it('matches exercises by id and then by name, the stored row winning', async () => {
    await save({ exercises: [lift(3, 'Hack squat', 'weighted', x(100, 5))] });
    await save({ id: id(101), exercises: [lift(4, ' hack  Squat', 'weighted', x(100, 5))] });
    expect(await counts()).toMatchObject({ exercises: 1, sets: 2 });

    await save({ id: id(102), exercises: [bench()] });
    await db.update(exercise).set({ name: 'Flat bench', normName: 'flat bench' }).where(eq(exercise.id, id(1)));
    await save({ id: id(103), exercises: [bench()] });
    expect((await get(id(103))).exercises[0].exercise).toEqual({ id: id(1), name: 'Flat bench', kind: 'weighted' });
    expect(await counts()).toMatchObject({ exercises: 2 });
  });

  it('takes the kind of the owner\'s exercise, not the one sent', async () => {
    await save({ exercises: [lift(2, 'Pull-up', 'bodyweight', x(null, 9))] });
    await save({ id: id(101), exercises: [lift(9, 'Pull-up', 'weighted', x(10, 5))] });
    expect((await get(id(101))).exercises).toEqual([
      { exercise: { id: id(2), name: 'Pull-up', kind: 'bodyweight' }, sets: [x(10, 5)] },
    ]);
    await save({ id: id(102), exercises: [bench()] });
    const asBodyweight = lift(1, 'Bench press', 'bodyweight', x(null, 5));
    expect(await messageOf(save({ id: id(103), exercises: [asBodyweight] }))).toBe('Enter a weight for Bench press.');
  });

  it('gives the owner their own exercise when the id belongs to someone else', async () => {
    const other = await addOtherUser(db);
    await db.insert(exercise).values({ id: id(1), userId: other, name: 'Secret', normName: 'secret', kind: 'bodyweight' });
    await save({ exercises: [bench()] });
    const [{ exercise: held }] = (await get()).exercises;
    expect(held).toMatchObject({ name: 'Bench press', kind: 'weighted' });
    expect(held.id).not.toBe(id(1));
    const [theirs] = await db.select().from(exercise).where(eq(exercise.id, id(1)));
    expect(theirs).toMatchObject({ userId: other, name: 'Secret' });
  });

  it('refuses what it cannot save, saying why', async () => {
    const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
    const cases: [Partial<FinishedSession>, string][] = [
      [{ exercises: [] }, 'Tick at least one set.'],
      [{ exercises: [{ ...bench(), sets: [] }] }, 'Tick at least one set of Bench press, or remove it.'],
      [{ exercises: [bench(x(501, 5))] }, 'Weight must be from 0 to 500 kg.'],
      [{ exercises: [bench(x(-1, 5))] }, 'Weight must be from 0 to 500 kg.'],
      [{ exercises: [bench(x(80, 0))] }, 'Reps must be a whole number from 1 to 200.'],
      [{ exercises: [bench(x(80, 2.5))] }, 'Reps must be a whole number from 1 to 200.'],
      [{ exercises: [bench(x(80, 201))] }, 'Reps must be a whole number from 1 to 200.'],
      [{ exercises: [bench(x(null, 5))] }, 'Enter a weight for Bench press.'],
      [{ exercises: [bench(), lift(5, 'bench press', 'weighted', x(80, 5))] }, 'Bench press is in the session twice.'],
      [{ exercises: many(51, (i) => lift(i + 1, `E${i}`, 'weighted', x(1, 1))) }, 'A session takes up to 50 exercises.'],
      [{ exercises: [bench(...many(51, () => x(80, 5)))] }, 'An exercise takes up to 50 sets.'],
      [{ exercises: [lift(1, 'a'.repeat(101), 'weighted', x(1, 1))] }, 'Keep exercise names to 100 characters.'],
      [{ exercises: [lift(1, '  ', 'weighted', x(1, 1))] }, 'Enter a name for each exercise.'],
      [{ name: 'a'.repeat(201) }, 'Keep the name to 200 characters.'],
      [{ day: '2026-12-17' }, 'Choose today or an earlier day.'],
      [{ minutes: 0 }, 'Duration must be from 1 to 1,440 minutes.'],
      [{ kcal: 5001 }, 'Calories burned must be from 0 to 5,000 kcal.'],
      [{ startedAt: 'yesterday' }, 'Enter a valid start time.'],
      [{ id: 'nope' }, 'That session has an invalid id.'],
      [{ exercises: [{ ...bench(), exercise: { id: 'nope', name: 'B', kind: 'weighted' } }] }, 'That exercise has an invalid id.'],
    ];
    for (const [over, message] of cases) expect(await messageOf(save(over))).toBe(message);
    expect(await counts()).toEqual({ workouts: 0, sessions: 0, sets: 0, exercises: 0 });
  });

  it('asks for a weight or a figure when neither is known', async () => {
    await db.delete(profile);
    expect(await messageOf(save())).toBe('Add your weight in Settings to get an estimate, or enter the energy.');
    expect(await save({ kcal: 200 })).toMatchObject({ kcal: 200 });
  });

  it('replaces the sets, day and figures, keeping the workout', async () => {
    await save();
    const [before] = (await stored()).workouts;
    const result = await updateGymSession(
      db,
      userId,
      finished({ name: 'Back', day: '2026-12-15', minutes: 30, hard: true, exercises: [bench(x(90, 3))] }),
      now,
    );
    expect(result).toEqual({ id: id(100), day: '2026-12-15', kcal: 240, isEstimate: true });
    const after = await stored();
    expect(after.workouts).toHaveLength(1);
    expect(after.workouts[0]).toMatchObject({ id: before.id, name: 'Back', day: '2026-12-15', minutes: 30, kcal: 240 });
    expect(after.sets).toHaveLength(1);
    expect((await get()).exercises).toEqual([bench(x(90, 3))]);
  });

  it('keeps startedAt unless a different valid one is given', async () => {
    await save();
    await updateGymSession(db, userId, finished({ startedAt: 'bad' }), now);
    expect((await get()).startedAt).toBe('2026-12-16T11:00:00.000Z');
    await updateGymSession(db, userId, finished({ startedAt: '2026-12-16T10:00:00Z' }), now);
    expect((await get()).startedAt).toBe('2026-12-16T10:00:00.000Z');
  });

  it('changes nothing when an update is refused', async () => {
    await save();
    const before = await stored();
    const exercises = [lift(3, 'Hack squat', 'weighted', x(null, 5))];
    expect(await messageOf(updateGymSession(db, userId, finished({ name: 'Back', exercises }), now))).toBe(
      'Enter a weight for Hack squat.',
    );
    expect(await stored()).toEqual(before);
  });

  it.each([
    ['deleteGymSession', () => deleteGymSession(db, userId, id(100))],
    ['deleteWorkout', async () => deleteWorkout(db, userId, (await stored()).workouts[0].id)],
  ])('%s removes the workout, session and sets, and keeps the exercises', async (_, remove) => {
    await save();
    await remove();
    expect(await counts()).toEqual({ workouts: 0, sessions: 0, sets: 0, exercises: 2 });
  });

  it('will not touch another user\'s session', async () => {
    const other = await addOtherUser(db);
    await save();
    const before = await stored();
    await expect(getGymSession(db, other, id(100))).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateGymSession(db, other, finished({ kcal: 1 }), now)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteGymSession(db, other, id(100))).rejects.toBeInstanceOf(NotFoundError);
    await expect(saveGymSession(db, other, finished({ kcal: 1 }), now)).rejects.toBeInstanceOf(ValidationError);
    expect(await stored()).toEqual(before);
    await expect(get('bad')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('will not touch another user\'s workout, even through the owner\'s own session', async () => {
    const other = await addOtherUser(db);
    await save();
    await db.update(manualWorkout).set({ userId: other });
    const { workouts } = await stored();
    await updateGymSession(db, userId, finished({ name: 'Back', kcal: 1 }), now);
    expect((await stored()).workouts).toEqual(workouts);
    await expect(deleteGymSession(db, userId, id(100))).rejects.toBeInstanceOf(NotFoundError);
    expect((await stored()).workouts).toEqual(workouts);
  });

  describe('and the plan', () => {
    const plan = async (name: string) =>
      (await addPlannedWorkouts(db, userId, { kind: 'gym', name, minutes: 60, days: [DAY] }, now))[0];
    const planned = async () =>
      (await loadWeekWorkouts(db, userId, '2026-12-14'))
        .flatMap((d) => d.planned)
        .map((p) => [p.id, p.status, p.done?.link ?? null, p.done?.gymSessionId ?? null]);

    it('ticks off the plan it was started from, whatever it is called by now', async () => {
      const chest = await plan('Chest');
      const legs = await plan('Legs');
      expect(await save({ plannedId: legs })).toEqual({ id: id(100), day: DAY, kcal: 280, isEstimate: true });
      const after = [
        [chest, 'planned', null, null],
        [legs, 'done', 'started', id(100)],
      ];
      expect(await planned()).toEqual(after);
      // Sent again, it is answered as saved and ticks off nothing more.
      await save({ plannedId: chest });
      expect(await planned()).toEqual(after);
      expect(await get()).toEqual({ ...finished(), savedKcal: 280 });
    });

    it('saves one session and one link when it is sent twice at once', async () => {
      const legs = await plan('Legs');
      const chest = await plan('Chest');
      await Promise.all([save({ plannedId: legs }), save({ plannedId: legs })]);
      expect(await counts()).toEqual({ workouts: 1, sessions: 1, sets: 3, exercises: 2 });
      expect(await planned()).toEqual([
        [legs, 'done', 'started', id(100)],
        [chest, 'planned', null, null],
      ]);
    });

    it.each(['removed', 'not an id'])('saves a session whose plan is %s, then matches it by name', async (state) => {
      const gone = await plan('Legs');
      const chest = await plan('Chest');
      await removePlannedWorkout(db, userId, gone);
      await save({ plannedId: state === 'removed' ? gone : state });
      expect(await counts()).toEqual({ workouts: 1, sessions: 1, sets: 3, exercises: 2 });
      expect(await planned()).toEqual([[chest, 'done', 'matched', id(100)]]);
    });

    it('saves a session whose plan is done, and the first link stays', async () => {
      const legs = await plan('Legs');
      await save({ id: id(101), plannedId: legs });
      await save({ plannedId: legs });
      expect(await counts()).toMatchObject({ workouts: 2, sessions: 2, sets: 6 });
      expect(await planned()).toEqual([[legs, 'done', 'started', id(101)]]);
      // With another plan of its name open, it is matched to that one.
      const chest = await plan('Chest');
      await save({ id: id(102), plannedId: legs });
      expect(await planned()).toEqual([
        [legs, 'done', 'started', id(101)],
        [chest, 'done', 'matched', id(102)],
      ]);
    });

    it('ticks off its plan when that was skipped', async () => {
      const legs = await plan('Legs');
      await skipPlannedWorkout(db, userId, legs);
      await save({ plannedId: legs });
      expect(await planned()).toEqual([[legs, 'done', 'started', id(100)]]);
      await deleteGymSession(db, userId, id(100));
      expect(await planned()).toEqual([[legs, 'planned', null, null]]);
    });

    it('ticks off a same-day plan of the same name when not started from one', async () => {
      const legs = await plan('Legs');
      const chest = await plan(' chest ');
      await save();
      expect(await planned()).toEqual([
        [legs, 'planned', null, null],
        [chest, 'done', 'matched', id(100)],
      ]);
    });

    it('leaves another user\'s plan alone', async () => {
      const chest = await plan('Chest');
      const other = await addOtherUser(db);
      await saveGymSession(db, other, finished({ kcal: 1, plannedId: chest }), now);
      expect(await counts()).toMatchObject({ workouts: 1, sessions: 1 });
      expect(await planned()).toEqual([[chest, 'planned', null, null]]);
    });

    // No write makes this link. It stands in for any the database refuses.
    it.each([
      ['was started from', true],
      ['matches', false],
    ])('is saved even if linking it to the plan it %s is refused', async (_, started) => {
      const chest = await plan('Chest');
      const other = await addOtherUser(db);
      await db
        .insert(manualWorkout)
        .values({ userId: other, day: DAY, name: 'X', kcal: 1, minutes: 1, plannedWorkoutId: chest, planLink: 'marked' });
      expect(await save({ plannedId: started ? chest : undefined })).toMatchObject({ id: id(100) });
      expect(await get()).toEqual({ ...finished(), savedKcal: 280 });
      const [mine] = await db.select().from(manualWorkout).where(eq(manualWorkout.userId, userId));
      expect(mine).toMatchObject({ plannedWorkoutId: null, planLink: null });
    });

    it('changes no link when it is edited', async () => {
      const legs = await plan('Legs');
      const chest = await plan('Chest');
      await save({ name: 'Back' });
      await updateGymSession(db, userId, finished({ plannedId: legs }), now);
      expect(await planned()).toEqual([
        [legs, 'planned', null, null],
        [chest, 'planned', null, null],
      ]);
      await save({ id: id(101), plannedId: legs });
      await updateGymSession(db, userId, finished({ id: id(101), day: '2026-12-15', plannedId: chest }), now);
      expect(await planned()).toEqual([
        [legs, 'done', 'started', id(101)],
        [chest, 'planned', null, null],
      ]);
    });

    it('ticks nothing off when the session is refused', async () => {
      const legs = await plan('Legs');
      await skipPlannedWorkout(db, userId, legs);
      const exercises = [lift(3, 'Hack squat', 'weighted', x(null, 5))];
      expect(await messageOf(save({ plannedId: legs, exercises }))).toBe('Enter a weight for Hack squat.');
      expect(await db.select().from(plannedWorkout)).toMatchObject([{ id: legs, skipped: true }]);
      expect(await planned()).toEqual([[legs, 'skipped', null, null]]);
    });
  });
});
