import { asc, desc, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { earlierBest, exercise, gymSession, gymSet, manualWorkout } from '@/db/schema';
import type { Day } from '@/domain/dates';
import {
  addEarlierBest as foldEarlierBest,
  addSession,
  emptyBook,
  type GymBook,
  type GymExercise,
  type SessionRecord,
} from '@/domain/gym-book';
import {
  bestsOf,
  mainBest,
  type Best,
  type BestKind,
  type Bests,
  type ExerciseKind,
  type SetFigures,
} from '@/domain/strength';
import { NotFoundError } from './errors';
import { checkId } from './schemas';

export type StrengthRow = { id: string; name: string; kind: ExerciseKind; main: { kind: BestKind; best: Best } };
export type ExercisePage = {
  exercise: GymExercise;
  kindFixed: boolean;
  bests: Bests;
  trend: { day: Day; value: number; estimated: boolean }[]; // value unrounded
  trendKind: BestKind | null;
  sessions: { id: string; name: string; day: Day; sets: SetFigures[] }[]; // latest first
  earlier: { id: string; set: SetFigures; day: Day }[];
};

/** Everything the owner has lifted: the sessions with their sets in order, and the earlier bests latest first. */
async function readHistory(db: Db, userId: string) {
  const [exercises, sessionRows, setRows, earlierRows] = await Promise.all([
    db
      .select({ id: exercise.id, name: exercise.name, kind: exercise.kind })
      .from(exercise)
      .where(eq(exercise.userId, userId)),
    db
      .select({ id: gymSession.id, startedAt: gymSession.startedAt, name: manualWorkout.name, day: manualWorkout.day })
      .from(gymSession)
      .innerJoin(manualWorkout, eq(manualWorkout.id, gymSession.workoutId))
      .where(eq(gymSession.userId, userId)),
    db
      .select({
        sessionId: gymSet.sessionId,
        exerciseId: gymSet.exerciseId,
        weightKg: gymSet.weightKg,
        reps: gymSet.reps,
      })
      .from(gymSet)
      .innerJoin(gymSession, eq(gymSession.id, gymSet.sessionId))
      .where(eq(gymSession.userId, userId))
      .orderBy(asc(gymSet.sessionId), asc(gymSet.exercisePosition), asc(gymSet.position)),
    db
      .select()
      .from(earlierBest)
      .where(eq(earlierBest.userId, userId))
      .orderBy(desc(earlierBest.day), desc(earlierBest.createdAt)),
  ]);

  const byId = new Map(exercises.map((e) => [e.id, e]));
  const sessions = new Map<string, SessionRecord>(
    sessionRows.map((row) => [row.id, { ...row, startedAt: row.startedAt.toISOString(), exercises: [] }]),
  );
  for (const { sessionId, exerciseId, weightKg, reps } of setRows) {
    // A session or exercise saved between these reads is left for the next one.
    const session = sessions.get(sessionId);
    const held = byId.get(exerciseId);
    if (!session || !held) continue;
    let entry = session.exercises.at(-1);
    if (entry?.exercise.id !== exerciseId) {
      entry = { exercise: held, sets: [] };
      session.exercises.push(entry);
    }
    entry.sets.push({ weightKg, reps });
  }

  const earlier = earlierRows.flatMap(({ id, exerciseId, weightKg, reps, day }) => {
    const held = byId.get(exerciseId);
    return held ? [{ id, exercise: held, set: { weightKg, reps }, day }] : [];
  });
  return { exercises, sessions: [...sessions.values()], earlier };
}

/** Folded the same way as on the phone, so both agree on "last" and the bests. */
function bookOf({ exercises, sessions, earlier }: Awaited<ReturnType<typeof readHistory>>, upTo: Day): GymBook {
  const book = sessions.reduce(addSession, emptyBook(upTo, exercises));
  return earlier.reduce(foldEarlierBest, book);
}

export async function loadGymBook(db: Db, userId: string, upTo: Day): Promise<GymBook> {
  return bookOf(await readHistory(db, userId), upTo);
}

/** Exercises with a best, latest first by the later of the last session and the newest earlier best. */
export async function listStrength(db: Db, userId: string, today: Day): Promise<StrengthRow[]> {
  const history = await readHistory(db, userId);
  const book = bookOf(history, today);
  const latest = new Map<string, Day>();
  const seen = (id: string, day: Day) => {
    if (day <= today && day > (latest.get(id) ?? '')) latest.set(id, day);
  };
  for (const best of history.earlier) seen(best.exercise.id, best.day);
  for (const { id, last } of book.exercises) if (last) seen(id, last.day);

  return book.exercises
    .flatMap(({ id, name, kind, bests }) => {
      const main = mainBest(kind, bests);
      return main ? [{ id, name, kind, main }] : [];
    })
    .sort((a, b) => latest.get(b.id)!.localeCompare(latest.get(a.id)!));
}

/** One point a day from that day's sets, oldest first. */
function trendOf(kind: ExerciseKind, sessions: { day: Day; sets: SetFigures[] }[]) {
  const sets = new Map<Day, SetFigures[]>();
  for (const session of sessions) sets.set(session.day, [...(sets.get(session.day) ?? []), ...session.sets]);
  const days = [...sets].sort(([a], [b]) => a.localeCompare(b)).flatMap(([day, ofDay]) => {
    const main = mainBest(kind, bestsOf(kind, ofDay.map((set) => ({ set, day }))));
    return main ? [{ day, kind: main.kind, value: main.best.value }] : [];
  });
  // A heaviest set is no max, so those days are left out unless there is nothing else.
  const maxes = days.filter((point) => point.kind !== 'heaviest');
  const points = maxes.length > 0 ? maxes : days;
  // An estimate must always be called one, so a single estimated point names the whole line.
  const trendKind = points.find((point) => point.kind === 'estimated')?.kind ?? points[0]?.kind ?? null;
  return {
    trend: points.map(({ day, kind, value }) => ({ day, value, estimated: kind === 'estimated' })),
    trendKind,
  };
}

export async function loadExercise(db: Db, userId: string, id: string, today: Day): Promise<ExercisePage> {
  checkId(id, 'Exercise');
  const history = await readHistory(db, userId);
  const held = bookOf(history, today).exercises.find((e) => e.id === id);
  if (!held) throw new NotFoundError('Exercise');

  const done = history.sessions.flatMap(({ id: sessionId, name, day, startedAt, exercises }) =>
    exercises
      .filter((entry) => entry.exercise.id === id)
      .map(({ sets }) => ({ id: sessionId, name, day, startedAt, sets })),
  );
  const earlier = history.earlier.filter((best) => best.exercise.id === id);
  const sessions = done
    .filter((session) => session.day <= today)
    .sort((a, b) => b.day.localeCompare(a.day) || b.startedAt.localeCompare(a.startedAt))
    .map(({ id: sessionId, name, day, sets }) => ({ id: sessionId, name, day, sets }));

  return {
    exercise: { id: held.id, name: held.name, kind: held.kind },
    kindFixed: done.length > 0 || earlier.length > 0,
    bests: held.bests,
    ...trendOf(held.kind, sessions),
    sessions,
    earlier: earlier.filter((best) => best.day <= today).map(({ id: bestId, set, day }) => ({ id: bestId, set, day })),
  };
}
