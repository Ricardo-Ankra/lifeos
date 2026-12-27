import { describe, expect, it } from 'vitest';
import {
  addEarlierBest,
  addSession,
  emptyBook,
  findExercise,
  type GymBook,
  type GymExercise,
  type SessionExercise,
  type SessionRecord,
} from './gym-book';
import { normaliseName } from './nutrition';
import { STARTER_EXERCISES } from './starter-exercises';
import type { SetFigures } from './strength';

const MON = '2026-12-14';
const TUE = '2026-12-15';
const WED = '2026-12-16';
const FRI = '2026-12-18';

const bench: GymExercise = { id: 'e1', name: 'Bench press', kind: 'weighted' };
const squat: GymExercise = { id: 'e2', name: 'Back squat', kind: 'weighted' };

const s = (weightKg: number | null, reps: number): SetFigures => ({ weightKg, reps });
const did = (exercise: GymExercise, ...sets: SetFigures[]): SessionExercise => ({ exercise, sets });
const session = (id: string, name: string, day: string, time: string, exercises: SessionExercise[]): SessionRecord => ({
  id,
  name,
  day,
  startedAt: `${day}T${time}:00.000Z`,
  exercises,
});
const fold = (book: GymBook, ...sessions: SessionRecord[]) => sessions.reduce(addSession, book);
const empty = () => emptyBook(FRI, [bench, squat]);

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

it('holds one session to copy per name, latest first, with the later spelling', () => {
  const book = fold(
    empty(),
    session('a', 'Chest', MON, '08:00', [did(bench, s(80, 5))]),
    session('b', 'Legs', TUE, '08:00', [did(squat, s(100, 5))]),
    session('c', ' chest ', WED, '08:00', [did(bench, s(82.5, 5))]),
  );
  expect(book.starts.map((start) => [start.id, start.name])).toEqual([
    ['c', ' chest '],
    ['b', 'Legs'],
  ]);
});

it('keeps only the session record of a finished session', () => {
  const finished = { ...session('a', 'Chest', MON, '08:00', []), minutes: 40, hard: false, kcal: 300 };
  expect(Object.keys(addSession(empty(), finished).starts[0]!)).toEqual(['id', 'name', 'day', 'startedAt', 'exercises']);
});

describe('order', () => {
  const orders = <T,>([a, b, c]: T[]) => [
    [a!, b!, c!],
    [a!, c!, b!],
    [b!, a!, c!],
    [b!, c!, a!],
    [c!, a!, b!],
    [c!, b!, a!],
  ];

  it.each([
    [
      'by day, then start time',
      [
        session('a', 'Chest', MON, '08:00', [did(bench, s(80, 5)), did(squat, s(100, 5))]),
        session('b', 'Chest', WED, '18:00', [did(bench, s(90, 3))]),
        // Logged later for an earlier time of the same day.
        session('c', 'Push', WED, '07:00', [did(bench, s(70, 8))]),
      ],
    ],
    [
      'by id when day and start time tie',
      [
        session('a', 'Chest', WED, '08:00', [did(bench, s(80, 5))]),
        session('c', 'chest', WED, '08:00', [did(bench, s(90, 3))]),
        session('b', 'Push', WED, '08:00', [did(bench, s(70, 8))]),
      ],
    ],
  ])('does not matter: %s', (_, sessions) => {
    const [first, ...rest] = orders(sessions).map((order) => fold(empty(), ...order));
    for (const book of rest) expect(book).toEqual(first);
    expect(findExercise(first!, 'bench press')?.last?.sets).toEqual([s(90, 3)]);
    expect(first!.starts.find((start) => normaliseName(start.name) === 'chest')?.exercises[0]?.sets).toEqual([s(90, 3)]);
  });
});

it('changes nothing when a session is folded in twice', () => {
  const one = session('a', 'Chest', MON, '08:00', [did(bench, s(80, 5), s(85, 1))]);
  const two = session('b', 'Chest', WED, '08:00', [did(bench, s(80, 8))]);
  const once = fold(empty(), one, two);
  expect(fold(once, one)).toEqual(once);
  expect(fold(once, two)).toEqual(once);
});

it('takes last from any session name, never from an earlier best', () => {
  let book = fold(
    empty(),
    session('a', 'Chest', MON, '08:00', [did(bench, s(80, 5))]),
    session('b', 'Push', TUE, '08:00', [did(bench, s(70, 8))]),
  );
  book = addEarlierBest(book, { exercise: bench, set: s(120, 1), day: WED });
  book = addEarlierBest(book, { exercise: squat, set: s(140, 1), day: WED });
  expect(findExercise(book, 'Bench press')?.last).toMatchObject({ day: TUE, sets: [s(70, 8)] });
  expect(findExercise(book, 'Bench press')?.bests.tested?.value).toBe(120);
  expect(findExercise(book, 'Back squat')).toMatchObject({ last: null, bests: { tested: { value: 140 } } });
});

it('leaves an earlier best on the same day out of last', () => {
  const trained = fold(empty(), session('a', 'Chest', MON, '08:00', [did(bench, s(80, 5))]));
  const book = addEarlierBest(trained, { exercise: bench, set: s(100, 1), day: MON });
  expect(findExercise(book, 'Bench press')?.last).toEqual(findExercise(trained, 'Bench press')?.last);
});

it('ignores what is dated after upTo', () => {
  const book = emptyBook(TUE, [bench]);
  expect(addSession(book, session('a', 'Chest', WED, '08:00', [did(bench, s(80, 5))]))).toBe(book);
  expect(addEarlierBest(book, { exercise: bench, set: s(80, 1), day: WED })).toBe(book);
});

it('matches an exercise by name when the id is new, keeping the first id', () => {
  const book = fold(
    emptyBook(FRI),
    session('a', 'Legs', MON, '08:00', [did({ id: 'h1', name: 'Hack squat', kind: 'weighted' }, s(100, 1))]),
    session('b', 'Legs day', WED, '08:00', [did({ id: 'h2', name: ' hack  squat', kind: 'bodyweight' }, s(60, 12))]),
  );
  expect(book.exercises).toHaveLength(1);
  // The second session's bests are worked out under the book's kind, weighted.
  expect(book.exercises[0]).toMatchObject({
    id: 'h1',
    name: 'Hack squat',
    kind: 'weighted',
    bests: { tested: { value: 100 }, heaviest: { value: 100 } },
  });
  expect(book.exercises[0]?.bests.reps).toBeUndefined();
  expect(book.starts[0]?.exercises[0]?.exercise).toEqual({ id: 'h1', name: 'Hack squat', kind: 'weighted' });
});

it('matches by id before name, keeping the name the book has', () => {
  const book = fold(
    emptyBook(FRI, [bench, { id: 'e3', name: 'Bench', kind: 'weighted' }]),
    session('a', 'Chest', MON, '08:00', [did({ id: 'e1', name: 'Bench', kind: 'weighted' }, s(80, 5))]),
  );
  expect(findExercise(book, 'Bench press')?.last?.sets).toEqual([s(80, 5)]);
  expect(findExercise(book, 'Bench')?.last).toBeNull();
  expect(book.starts[0]?.exercises[0]?.exercise).toEqual(bench);
});

it('orders exercises by last, latest first, then the unused by name', () => {
  const curl: GymExercise = { id: 'e4', name: 'Curl', kind: 'weighted' };
  const dip: GymExercise = { id: 'e5', name: 'Dip', kind: 'bodyweight' };
  const book = fold(
    emptyBook(FRI, [dip, curl, squat, bench]),
    session('a', 'Legs', MON, '08:00', [did(squat, s(100, 5))]),
    session('b', 'Chest', TUE, '08:00', [did(bench, s(80, 5))]),
  );
  expect(book.exercises.map((exercise) => exercise.name)).toEqual(['Bench press', 'Back squat', 'Curl', 'Dip']);
  expect(emptyBook(FRI, [dip, curl]).exercises.map((exercise) => exercise.name)).toEqual(['Curl', 'Dip']);
});

it('mutates none of its inputs', () => {
  const book = deepFreeze(fold(empty(), session('a', 'Chest', MON, '08:00', [did(bench, s(80, 5))])));
  const next = deepFreeze(session('b', 'Chest', TUE, '08:00', [did(bench, s(85, 5)), did(squat, s(100, 5))]));
  expect(() => addSession(book, next)).not.toThrow();
  expect(() => addEarlierBest(book, deepFreeze({ exercise: bench, set: s(90, 1), day: MON }))).not.toThrow();
  expect(() => emptyBook(FRI, deepFreeze([squat, bench]))).not.toThrow();
});

it('has no two starter exercises of the same name', () => {
  const names = STARTER_EXERCISES.map((exercise) => normaliseName(exercise.name));
  expect(new Set(names).size).toBe(names.length);
  expect(names).toHaveLength(41);
});

// The weight on such a machine is help, so more of it would read as a new best.
it('has no assisted exercise to start from', () =>
  expect(STARTER_EXERCISES.filter(({ name }) => /assisted/i.test(name))).toEqual([]));
