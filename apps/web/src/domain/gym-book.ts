import type { Day } from './dates';
import { normaliseName } from './nutrition';
import { bestsOf, mergeBests, type Bests, type ExerciseKind, type SetFigures } from './strength';

export type GymExercise = { id: string; name: string; kind: ExerciseKind };
export type SessionExercise = { exercise: GymExercise; sets: SetFigures[] };
export type SessionRecord = { id: string; name: string; day: Day; startedAt: string; exercises: SessionExercise[] };
/** `kcal` left out means estimate it. `plannedId` is the plan it was started from. */
export type FinishedSession = SessionRecord & { minutes: number; hard: boolean; kcal?: number; plannedId?: string };
export type EarlierBest = { exercise: GymExercise; set: SetFigures; day: Day };
export type BookExercise = GymExercise & {
  last: { id: string; day: Day; startedAt: string; sets: SetFigures[] } | null; // id: the session's, to break ties
  bests: Bests;
};
export type GymBook = { upTo: Day; starts: SessionRecord[]; exercises: BookExercise[] };

export const DEFAULT_SESSION_NAME = 'Gym session';

type When = { id: string; day: Day; startedAt: string };

/** Above 0 when a is the later. Ids settle a tie, so the order of folding never matters. */
function compareWhen(a: When, b: When): number {
  return a.day.localeCompare(b.day) || a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id);
}

function compareExercises(a: BookExercise, b: BookExercise): number {
  const recent = a.last && b.last ? compareWhen(b.last, a.last) : Number(!a.last) - Number(!b.last);
  return recent || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

const unused = ({ id, name, kind }: GymExercise): BookExercise => ({ id, name, kind, last: null, bests: {} });

export function emptyBook(upTo: Day, exercises: GymExercise[] = []): GymBook {
  return { upTo, starts: [], exercises: exercises.map(unused).sort(compareExercises) };
}

function byName(exercises: BookExercise[], name: string): BookExercise | undefined {
  const wanted = normaliseName(name);
  return exercises.find((exercise) => normaliseName(exercise.name) === wanted);
}

export function findExercise(book: GymBook, name: string): BookExercise | undefined {
  return byName(book.exercises, name);
}

/** The book's own exercise for this one, or a new one it does not hold yet. */
function match(exercises: BookExercise[], exercise: GymExercise): BookExercise {
  return (
    exercises.find(({ id }) => id === exercise.id) ??
    byName(exercises, exercise.name) ??
    unused(exercise)
  );
}

function put(exercises: BookExercise[], next: BookExercise): BookExercise[] {
  return [...exercises.filter(({ id }) => id !== next.id), next];
}

export function addSession(book: GymBook, session: SessionRecord): GymBook {
  if (session.day > book.upTo) return book;
  const { id, name, day, startedAt } = session;
  let exercises = book.exercises;
  const done = session.exercises.map(({ exercise, sets }): SessionExercise => {
    const held = match(exercises, exercise);
    const last = !held.last || compareWhen(session, held.last) >= 0 ? { id, day, startedAt, sets } : held.last;
    const bests = mergeBests(held.bests, bestsOf(held.kind, sets.map((set) => ({ set, day }))));
    exercises = put(exercises, { ...held, last, bests });
    return { exercise: { id: held.id, name: held.name, kind: held.kind }, sets };
  });

  const start: SessionRecord = { id, name, day, startedAt, exercises: done };
  const sameName = (other: SessionRecord) => normaliseName(other.name) === normaliseName(name);
  const standing = book.starts.find(sameName);
  const starts =
    standing && compareWhen(start, standing) < 0
      ? book.starts
      : [...book.starts.filter((other) => !sameName(other)), start].sort((a, b) => compareWhen(b, a));

  return { upTo: book.upTo, starts, exercises: [...exercises].sort(compareExercises) };
}

export function addEarlierBest(book: GymBook, { exercise, set, day }: EarlierBest): GymBook {
  if (day > book.upTo) return book;
  const held = match(book.exercises, exercise);
  const bests = mergeBests(held.bests, bestsOf(held.kind, [{ set, day }]));
  return { ...book, exercises: put(book.exercises, { ...held, bests }).sort(compareExercises) };
}
