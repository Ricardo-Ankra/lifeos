import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { manualWorkout, profile, timedResult, timedSession } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import type { PlacedResult, TimedInput, TimedResult } from '@/domain/timed';
import { NotFoundError, ValidationError } from './errors';
import { undoWorkoutDone } from './planned-log';
import { addPlannedWorkouts, loadWeekWorkouts } from './planned-workouts';
import { addOtherUser, setup } from './test-helpers';
import { addEarlierTime, deleteEarlierTime, getTimed, lastStations, listTimes, saveTimed, updateTimed } from './timed';
import { deleteWorkout, listWorkouts } from './workouts';

const now = new Date('2026-12-16T13:00:00Z');
const DAY = '2026-12-16';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const none = { metres: null, reps: null, weightKg: null, division: null };
const run = (metres: number, seconds: number, position = 0): PlacedResult => ({ ...none, event: 'run', metres, seconds, position });
const push = (weightKg: number | null, seconds: number, position = 0): PlacedResult => ({
  ...none, event: 'sled-push', metres: 50, weightKg, seconds, position,
});
const sim = (seconds: number): PlacedResult => ({ ...none, event: 'sim', division: 'men-open', seconds, position: 0 });

const input = (over: Partial<TimedInput> = {}): TimedInput => ({
  id: id(1), kind: 'run', day: DAY, name: '', results: [run(8000, 2880)], ...over,
});
const session = (over: Partial<TimedInput> = {}) =>
  input({ kind: 'hyrox', minutes: 60, results: [push(152, 150), push(152, 160, 1), run(1000, 290, 2)], ...over });

describe('timed workouts', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    await db.insert(profile).values({ userId, startWeightKg: 80 });
  });
  afterEach(closeTestDbs);

  const save = (over: Partial<TimedInput> = {}) => saveTimed(db, userId, input(over), now);
  const messageOf = (p: Promise<unknown>) =>
    p.then(() => 'saved', (e) => (e instanceof ValidationError ? Object.values(e.fields)[0] : `${e}`));

  it('saves a run as an ordinary workout, with its energy estimated by its pace', async () => {
    await save({ results: [run(8000, 2880), run(5000, 1750, 1)] });
    // 48 min at 6 min a km: 9.3 x 80 x 0.8 = 595.
    expect(await listWorkouts(db, userId, DAY)).toMatchObject([
      { id: id(1), name: '8 km run', minutes: 48, kcal: 600, isEstimate: true, activity: 'run', timed: true, gymSessionId: null },
    ]);
    expect(await getTimed(db, userId, id(1))).toMatchObject({ kind: 'run', ownName: false, results: [{ metres: 8000 }, { metres: 5000 }] });
  });

  it('keeps a typed burn and name', async () => {
    await save({ kcal: 512, name: 'Parkrun' });
    expect(await getTimed(db, userId, id(1))).toMatchObject({ name: 'Parkrun', ownName: true, kcal: 512, isEstimate: false });
  });

  it('saves once when sent twice, also at once', async () => {
    await Promise.all([save(), save()]);
    expect(await db.select().from(manualWorkout)).toHaveLength(1);
    expect(await db.select().from(timedResult)).toHaveLength(1);
  });

  it('takes what was put right before sending again, when the first answer was lost', async () => {
    await save();
    await save({ results: [run(8000, 2820), run(5000, 1700, 1)] });
    expect(await db.select().from(manualWorkout)).toMatchObject([{ minutes: 47 }]);
    expect((await getTimed(db, userId, id(1))).results.map((r) => r.seconds)).toEqual([2820, 1700]);
    expect(await messageOf(save({ results: [] }))).toBe('Add at least one time.');
  });

  it('saves a session of stations at the length typed, and a sim at its own time', async () => {
    await saveTimed(db, userId, session(), now);
    await save({ id: id(2), kind: 'sim', results: [sim(5400), run(1000, 300, 1), push(152, 170, 4)] });
    const rows = await listWorkouts(db, userId, DAY);
    expect(rows.map((w) => [w.name, w.minutes, w.activity])).toEqual([['Hyrox session', 60, 'hiit'], ['Hyrox sim', 90, 'hiit']]);
    expect((await getTimed(db, userId, id(2))).results.map((r) => r.position)).toEqual([0, 1, 4]);
  });

  it.each<[string, TimedInput]>([
    ['Enter a weight for Sled push.', session({ results: [push(null, 150)] })],
    ['The times add up to more than that.', session({ minutes: 4 })],
    ['Duration must be from 1 to 1,440 minutes.', session({ minutes: undefined })],
    ['Your fastest 5 km must be shorter than the whole run, in distance and time.', input({ results: [run(5000, 1500), run(5000, 1400, 1)] })],
    ['Your fastest 5 km must be shorter than the whole run, in distance and time.', input({ results: [run(8000, 1500), run(5000, 1500, 1)] })],
    ['The splits add up to more than the whole time.', input({ kind: 'sim', results: [sim(600), run(1000, 300, 1), run(1000, 301, 3)] })],
    ['Choose a division.', input({ kind: 'sim', results: [{ ...sim(5400), division: null }] })],
    ['Choose today or an earlier day.', input({ day: '2026-12-17' })],
    ['Add at least one time.', input({ results: [] })],
    ['Enter a time up to 24 hours.', input({ results: [run(5000, 0)] })],
    ['Those results could not be read. Try again.', input({ results: [run(8000, 2880), run(5000, 1500)] })],
    ['Those results could not be read. Try again.', input({ results: [push(152, 100)] })],
  ])('refuses: %s', async (message, wrong) => {
    expect(await messageOf(saveTimed(db, userId, wrong, now))).toBe(message);
    expect(await db.select().from(manualWorkout)).toEqual([]);
  });

  it('allows times that fill part of the last minute', async () => {
    expect(await messageOf(saveTimed(db, userId, session({ minutes: 2, results: [push(152, 150)] }), now))).toBe('saved');
  });

  it('drops figures its event is not measured by', async () => {
    await saveTimed(db, userId, session({ results: [{ ...push(20, 200), event: 'row', reps: 3, division: 'men-pro' }] }), now);
    expect((await getTimed(db, userId, id(1))).results).toEqual([
      { event: 'row', metres: 50, reps: null, weightKg: null, division: null, seconds: 200, position: 0 },
    ]);
  });

  it('changes a workout, replacing its times', async () => {
    await save({ results: [run(8000, 2880), run(5000, 1750, 1)] });
    await updateTimed(db, userId, input({ day: '2026-12-15', results: [run(5000, 1500)] }), now);
    expect(await getTimed(db, userId, id(1))).toMatchObject({ day: '2026-12-15', name: '5 km run', minutes: 25, results: [{ metres: 5000 }] });
    await expect(updateTimed(db, userId, input({ id: id(9) }), now)).rejects.toThrow(NotFoundError);
  });

  it('goes with its workout when that is deleted', async () => {
    await save();
    await deleteWorkout(db, userId, id(1));
    expect(await db.select().from(timedSession)).toEqual([]);
    expect(await db.select().from(timedResult)).toEqual([]);
  });

  it('names the bests a workout set over what came before it', async () => {
    await save({ day: '2026-12-10', results: [run(5000, 1500)] });
    await save({ id: id(2), results: [run(5000, 1450)] });
    await save({ id: id(3), results: [run(5000, 1460)] });
    const best = async (n: number) => (await getTimed(db, userId, id(n))).newBests;
    expect([await best(1), await best(2), await best(3)]).toEqual([[], ['5 km run'], []]);
  });

  describe('plans', () => {
    const plan = async (activity: string) => {
      await addPlannedWorkouts(db, userId, { kind: 'activity', name: '', activity, minutes: 40, days: [DAY] }, now);
      return (await planned())[0].id;
    };
    const planned = async () => (await loadWeekWorkouts(db, userId, '2026-12-14')).find((d) => d.day === DAY)!.planned;

    it('ticks off the plan it was logged from', async () => {
      const plannedId = await plan('yoga');
      await save({ plannedId, name: 'Yoga' });
      expect(await planned()).toMatchObject([{ status: 'done', done: { workoutId: id(1), link: 'started', timed: true, name: '8 km run' } }]);
      // The times would go with it, so it is deleted from its own screen, as a gym session is.
      await expect(undoWorkoutDone(db, userId, plannedId)).rejects.toThrow(ValidationError);
    });

    it('ticks off a planned run whatever the pace turned out to be', async () => {
      await plan('run');
      await save({ results: [run(5000, 5 * 420)] });
      expect(await planned()).toMatchObject([{ status: 'done', done: { activity: 'jog', link: 'matched' } }]);
    });
  });

  describe('earlier times', () => {
    const five: TimedResult = { ...none, event: 'run', metres: 5000, seconds: 1400 };

    it('counts as a time but not as a workout', async () => {
      await addEarlierTime(db, userId, { ...five, day: '2024-05-01' }, now);
      await save({ results: [run(5000, 1450)] });
      const times = await listTimes(db, userId, DAY);
      expect(times.map((t) => [t.day, t.seconds, t.workoutId]).sort()).toEqual([['2024-05-01', 1400, null], [DAY, 1450, id(1)]]);
      expect((await getTimed(db, userId, id(1))).newBests).toEqual([]);
      expect(await db.select().from(manualWorkout)).toHaveLength(1);
      expect(await listTimes(db, userId, '2026-12-15')).toHaveLength(1);
    });

    it('is deleted by its own id only', async () => {
      await addEarlierTime(db, userId, { ...five, day: DAY }, now);
      await save();
      const times = await listTimes(db, userId, DAY);
      const [earlier, logged] = [times.find((t) => !t.workoutId)!, times.find((t) => t.workoutId)!];
      await expect(deleteEarlierTime(db, userId, logged.id)).rejects.toThrow(NotFoundError);
      await deleteEarlierTime(db, userId, earlier.id);
      expect(await listTimes(db, userId, DAY)).toHaveLength(1);
    });

    it('is refused in the future or without its figures', async () => {
      expect(await messageOf(addEarlierTime(db, userId, { ...five, day: '2026-12-17' }, now))).toBe('Choose today or an earlier day.');
      expect(await messageOf(addEarlierTime(db, userId, { ...push(null, 100), day: DAY }, now))).toBe('Enter a weight for Sled push.');
    });
  });

  it('gives each station as it was last done', async () => {
    await saveTimed(db, userId, session({ day: '2026-12-10' }), now);
    await saveTimed(db, userId, session({ id: id(2), results: [push(102, 80)] }), now);
    expect(lastStations(await listTimes(db, userId, DAY))).toEqual({ 'sled-push': { metres: 50, reps: null, weightKg: 102 } });
  });

  it("never touches another owner's", async () => {
    await save();
    const other = await addOtherUser(db);
    await expect(getTimed(db, other, id(1))).rejects.toThrow(NotFoundError);
    await expect(updateTimed(db, other, input(), now)).rejects.toThrow(NotFoundError);
    expect(await messageOf(saveTimed(db, other, input({ kcal: 1 }), now))).toBe('That workout has an invalid id.');
    expect(await listTimes(db, other, DAY)).toEqual([]);
  });
});
