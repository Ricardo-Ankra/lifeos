import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { profile } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import {
  addEarlierBest as foldEarlierBest,
  addSession,
  emptyBook,
  type FinishedSession,
  type GymExercise,
  type SessionExercise,
} from '@/domain/gym-book';
import type { ExerciseKind, SetFigures } from '@/domain/strength';
import { NotFoundError } from './errors';
import { addEarlierBest, openExercise } from './exercises';
import { listStrength, loadExercise, loadGymBook } from './gym-book';
import { deleteGymSession, saveGymSession, updateGymSession } from './gym-sessions';
import { addOtherUser, setup } from './test-helpers';

const now = new Date('2026-12-18T13:00:00Z');
const TUE = '2026-12-15';
const WED = '2026-12-16';
const FRI = '2026-12-18';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const x = (weightKg: number | null, reps: number) => ({ weightKg, reps });
const ex = (n: number, name: string, kind: ExerciseKind = 'weighted'): GymExercise => ({ id: id(n), name, kind });
const BENCH = ex(1, 'Bench press');
const PULL = ex(2, 'Pull-up', 'bodyweight');
const did = (exercise: GymExercise, ...sets: SetFigures[]): SessionExercise => ({ exercise, sets });

const session = (n: number, day: string, exercises: SessionExercise[], time = '11:00'): FinishedSession => ({
  id: id(100 + n),
  name: 'Chest',
  day,
  startedAt: `${day}T${time}:00.000Z`,
  minutes: 60,
  hard: false,
  exercises,
});

describe('gym book', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    await db.insert(profile).values({ userId, startWeightKg: 80 });
  });
  afterEach(closeTestDbs);

  const save = (s: FinishedSession) => saveGymSession(db, userId, s, now);
  const earlier = (exercise: GymExercise, set: SetFigures, day: string) =>
    addEarlierBest(db, userId, exercise.id, { ...set, day }, now);
  /** An exercise with no session: the server picks its id. */
  const create = async (e: GymExercise) => ({ ...e, id: await openExercise(db, userId, e) });

  describe('loadGymBook', () => {
    it('is the fold of the saved sessions and earlier bests, with unused exercises', async () => {
      const first = session(1, TUE, [did(BENCH, x(80, 5), x(100, 1)), did(PULL, x(null, 9))]);
      const second = session(2, FRI, [did(PULL, x(5, 7)), did(BENCH, x(85, 3))]);
      await save(first);
      await save(second);
      await earlier(PULL, x(20, 4), '2025-01-02');
      const row = await create(ex(3, 'Row'));

      let expected = emptyBook(FRI, [BENCH, PULL, row]);
      expected = addSession(addSession(expected, first), second);
      expected = foldEarlierBest(expected, { exercise: PULL, set: x(20, 4), day: '2025-01-02' });
      expect(await loadGymBook(db, userId, FRI)).toEqual(expected);
      expect(expected.exercises.at(-1)).toEqual({ ...row, last: null, bests: {} });
    });

    it('leaves out everything after upTo', async () => {
      await save(session(1, TUE, [did(BENCH, x(80, 5))]));
      await save({ ...session(2, FRI, [did(BENCH, x(120, 1))]), name: 'Friday' });
      const book = await loadGymBook(db, userId, TUE);
      expect(book.starts.map((s) => s.day)).toEqual([TUE]);
      const startedAt = `${TUE}T11:00:00.000Z`;
      expect(book.exercises[0].last).toEqual({ id: id(101), day: TUE, startedAt, sets: [x(80, 5)] });
      expect(book.exercises[0].bests.tested).toBeUndefined();
      expect(book.exercises[0].bests.heaviest?.value).toBe(80);
    });

    it('follows a session that is moved or deleted', async () => {
      await save(session(1, TUE, [did(BENCH, x(80, 5))]));
      await save(session(2, WED, [did(BENCH, x(90, 5))]));
      const bench = async () => (await loadGymBook(db, userId, FRI)).exercises[0];
      expect((await bench()).last?.id).toBe(id(102));
      await updateGymSession(db, userId, session(1, FRI, [did(BENCH, x(80, 5))]), now);
      expect((await bench()).last).toMatchObject({ id: id(101), day: FRI });
      await deleteGymSession(db, userId, id(102));
      expect((await bench()).bests.heaviest?.value).toBe(80);
    });

    it('holds only the owner\'s rows', async () => {
      const other = await addOtherUser(db);
      await save(session(1, TUE, [did(BENCH, x(80, 5))]));
      await earlier(BENCH, x(90, 1), TUE);
      expect(await loadGymBook(db, other, FRI)).toEqual(emptyBook(FRI));
    });
  });

  describe('listStrength', () => {
    it('lists latest first, by session or earlier best, leaving out unused exercises', async () => {
      const squat = await create(ex(3, 'Squat'));
      await create(ex(4, 'Row'));
      await save(session(1, TUE, [did(BENCH, x(80, 5))]));
      await save(session(2, WED, [did(PULL, x(null, 9))]));
      await earlier(squat, x(140, 1), '2026-12-17');
      // Newer than its only session, so it moves the exercise to the top.
      await earlier(BENCH, x(100, 1), FRI);

      const rows = await listStrength(db, userId, FRI);
      expect(rows).toEqual([
        { ...BENCH, main: { kind: 'tested', best: { value: 100, set: x(100, 1), day: FRI } } },
        { ...squat, main: { kind: 'tested', best: { value: 140, set: x(140, 1), day: '2026-12-17' } } },
        { ...PULL, main: { kind: 'reps', best: { value: 9, set: x(null, 9), day: WED } } },
      ]);
    });
  });

  describe('loadExercise', () => {
    const load = (e: GymExercise) => loadExercise(db, userId, e.id, FRI);

    it('gives the exercise, its bests, sessions and earlier bests, latest first', async () => {
      await save(session(1, WED, [did(BENCH, x(80, 5))], '15:00'));
      await save({ ...session(2, WED, [did(BENCH, x(85, 5))], '08:00'), name: 'Morning' });
      await save(session(3, TUE, [did(PULL, x(null, 9)), did(BENCH, x(70, 5), x(70, 4))]));
      await earlier(BENCH, x(90, 2), '2025-03-01');
      await earlier(BENCH, x(95, 1), '2025-06-01');

      const page = await load(BENCH);
      expect(page.exercise).toEqual(BENCH);
      expect(page.kindFixed).toBe(true);
      expect(page.bests).toEqual((await loadGymBook(db, userId, FRI)).exercises.find((e) => e.id === BENCH.id)!.bests);
      expect(page.sessions).toEqual([
        { id: id(101), name: 'Chest', day: WED, sets: [x(80, 5)] },
        { id: id(102), name: 'Morning', day: WED, sets: [x(85, 5)] },
        { id: id(103), name: 'Chest', day: TUE, sets: [x(70, 5), x(70, 4)] },
      ]);
      expect(page.earlier).toEqual([
        { id: expect.any(String), set: x(95, 1), day: '2025-06-01' },
        { id: expect.any(String), set: x(90, 2), day: '2025-03-01' },
      ]);
    });

    it('is empty for an exercise not yet used, whose kind can still change', async () => {
      const bench = await create(BENCH);
      expect(await load(bench)).toEqual({
        exercise: bench,
        kindFixed: false,
        bests: {},
        trend: [],
        trendKind: null,
        sessions: [],
        earlier: [],
      });
    });

    it('fixes the kind for an earlier best alone, which has no trend', async () => {
      const bench = await create(BENCH);
      await earlier(bench, x(90, 2), TUE);
      expect(await load(bench)).toMatchObject({ kindFixed: true, trend: [], trendKind: null, sessions: [] });
    });

    it('plots one point a day, the higher of tested and estimated', async () => {
      await save(session(1, TUE, [did(BENCH, x(60, 7))]));
      await save(session(2, TUE, [did(BENCH, x(90, 1))], '17:00'));
      await save(session(3, WED, [did(BENCH, x(80, 5))]));
      await save(session(4, FRI, [did(BENCH, x(200, 15))]));
      const page = await load(BENCH);
      expect(page.trend).toEqual([
        { day: TUE, value: 90, estimated: false },
        { day: WED, value: (80 * 35) / 30, estimated: true },
      ]);
      // One estimated point is enough for the line to be called estimated.
      expect(page.trendKind).toBe('estimated');
    });

    it('calls the line tested when every point is', async () => {
      await save(session(1, TUE, [did(BENCH, x(90, 1))]));
      expect(await load(BENCH)).toMatchObject({ trend: [{ day: TUE, value: 90, estimated: false }], trendKind: 'tested' });
    });

    it('plots the heaviest set when no day has a max', async () => {
      await save(session(1, TUE, [did(BENCH, x(40, 15), x(50, 12))]));
      await save(session(2, WED, [did(BENCH, x(55, 11))]));
      expect(await load(BENCH)).toMatchObject({
        trend: [
          { day: TUE, value: 50, estimated: false },
          { day: WED, value: 55, estimated: false },
        ],
        trendKind: 'heaviest',
      });
    });

    it('plots reps for bodyweight', async () => {
      await save(session(1, TUE, [did(PULL, x(null, 9), x(10, 6))]));
      await save(session(2, WED, [did(PULL, x(null, 11))]));
      expect(await load(PULL)).toMatchObject({
        trend: [
          { day: TUE, value: 9, estimated: false },
          { day: WED, value: 11, estimated: false },
        ],
        trendKind: 'reps',
      });
    });

    it('will not show another user\'s exercise', async () => {
      const other = await addOtherUser(db);
      const bench = await create(BENCH);
      await expect(loadExercise(db, other, bench.id, FRI)).rejects.toBeInstanceOf(NotFoundError);
      await expect(loadExercise(db, userId, 'bad', FRI)).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
