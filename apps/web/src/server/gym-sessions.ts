import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { exercise, gymSession, gymSet, manualWorkout } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { DEFAULT_SESSION_NAME, type FinishedSession, type SessionExercise } from '@/domain/gym-book';
import { normaliseName } from '@/domain/nutrition';
import { EXERCISE_KINDS } from '@/domain/strength';
import { ensureExercise } from './exercises';
import { isUniqueViolation, NotFoundError, parseInput, ValidationError } from './errors';
import { checkId, dayString } from './schemas';
import { prepareWorkout } from './workouts';

export type SavedSession = { id: string; day: Day; kcal: number; isEstimate: boolean };

const WEIGHT = 'Weight must be from 0 to 500 kg.';
const REPS = 'Reps must be a whole number from 1 to 200.';
const NO_SETS = 'Tick at least one set.';
const EXERCISE_NAME = 'Enter a name for each exercise.';

const setSchema = z.object({
  weightKg: z.number({ error: WEIGHT }).min(0, WEIGHT).max(500, WEIGHT).nullable(),
  reps: z.number({ error: REPS }).int(REPS).min(1, REPS).max(200, REPS),
});

const exerciseSchema = z
  .object({
    exercise: z.object({
      id: z.uuid('That exercise has an invalid id.'),
      name: z
        .string({ error: EXERCISE_NAME })
        .trim()
        .max(100, 'Keep exercise names to 100 characters.')
        .refine((name) => normaliseName(name) !== '', EXERCISE_NAME),
      kind: z.enum(EXERCISE_KINDS, { error: 'Choose weighted or bodyweight.' }),
    }),
    sets: z.array(setSchema).max(50, 'An exercise takes up to 50 sets.'),
  })
  .superRefine((entry, context) => {
    if (entry.sets.length === 0) {
      context.addIssue({ code: 'custom', message: `Tick at least one set of ${entry.exercise.name}, or remove it.` });
    }
  });

// Minutes and energy are left to prepareWorkout, which holds the workout's own rules.
const sessionSchema = z.object({
  id: z.uuid('That session has an invalid id.'),
  name: z.string({ error: 'Enter a name.' }).trim().max(200, 'Keep the name to 200 characters.'),
  day: dayString,
  startedAt: z.iso
    .datetime({ offset: true, error: 'Enter a valid start time.' })
    .transform((time) => new Date(time).toISOString()),
  minutes: z.custom<number>(),
  hard: z.boolean({ error: 'Choose an effort.' }),
  kcal: z.custom<number>().optional(),
  exercises: z.array(exerciseSchema).min(1, NO_SETS).max(50, 'A session takes up to 50 exercises.'),
});

// An edit keeps the stored start unless it brings a different valid one.
const editSchema = sessionSchema.extend({ startedAt: sessionSchema.shape.startedAt.optional().catch(undefined) });

function checkPastDay(day: Day, now: Date): void {
  if (day > logDayFor(now)) throw new ValidationError({ day: 'Choose today or an earlier day.' });
}

/** Creates any new exercises, and works out the workout row and the sets. Call inside a transaction. */
async function prepareSession(tx: Db, userId: string, session: z.output<typeof editSchema>, now: Date) {
  const sets: Omit<typeof gymSet.$inferInsert, 'sessionId'>[] = [];
  const seen = new Set<string>();
  for (const [exercisePosition, entry] of session.exercises.entries()) {
    const held = await ensureExercise(tx, userId, entry.exercise);
    if (seen.has(held.id)) throw new ValidationError({ exercises: `${held.name} is in the session twice.` });
    seen.add(held.id);
    for (const [position, { weightKg, reps }] of entry.sets.entries()) {
      if (held.kind === 'weighted' && weightKg === null) {
        throw new ValidationError({ exercises: `Enter a weight for ${held.name}.` });
      }
      sets.push({ exerciseId: held.id, exercisePosition, position, weightKg, reps });
    }
  }

  const name = session.name || DEFAULT_SESSION_NAME;
  const activity = session.hard ? 'weights-hard' : 'weights';
  const { minutes, kcal, day } = session;
  const workout = await prepareWorkout(tx, userId, { name, kcal, minutes, activity, day }, now);
  // A workout named after an activity follows the activity. A session keeps the name it was given.
  return { workout: { ...workout, name }, sets };
}

async function savedSession(db: Db, userId: string, id: string): Promise<SavedSession | null> {
  const [row] = await db
    .select({ id: gymSession.id, day: manualWorkout.day, kcal: manualWorkout.kcal, isEstimate: manualWorkout.isEstimate })
    .from(gymSession)
    .innerJoin(manualWorkout, eq(manualWorkout.id, gymSession.workoutId))
    .where(and(eq(gymSession.id, id), eq(gymSession.userId, userId)));
  return row ?? null;
}

export async function saveGymSession(db: Db, userId: string, input: FinishedSession, now: Date): Promise<SavedSession> {
  // A repeat of a saved session is answered from the database, whatever has happened to it since.
  const id = parseInput(sessionSchema.pick({ id: true }), input).id;
  const stored = await savedSession(db, userId, id);
  if (stored) return stored;

  const session = parseInput(sessionSchema, input);
  checkPastDay(session.day, now);
  try {
    return await db.transaction(async (tx) => {
      const { workout, sets } = await prepareSession(tx, userId, session, now);
      const [{ id: workoutId }] = await tx
        .insert(manualWorkout)
        .values({ userId, ...workout })
        .returning({ id: manualWorkout.id });
      await tx.insert(gymSession).values({ id, userId, workoutId, startedAt: new Date(session.startedAt) });
      await tx.insert(gymSet).values(sets.map((set) => ({ ...set, sessionId: id })));
      return { id, day: workout.day, kcal: workout.kcal, isEstimate: workout.isEstimate };
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // The same session, saved by a request that was in flight at the same time.
    const saved = await savedSession(db, userId, id);
    if (saved) return saved;
    throw new ValidationError({ id: 'That session has an invalid id.' });
  }
}

export async function updateGymSession(db: Db, userId: string, input: FinishedSession, now: Date): Promise<SavedSession> {
  const id = checkId(input.id, 'Gym session');
  const session = parseInput(editSchema, input);
  checkPastDay(session.day, now);
  return db.transaction(async (tx) => {
    // Locked, so two edits at once cannot both add their sets.
    const [row] = await tx
      .select({ workoutId: gymSession.workoutId })
      .from(gymSession)
      .where(and(eq(gymSession.id, id), eq(gymSession.userId, userId)))
      .for('update');
    if (!row) throw new NotFoundError('Gym session');
    const { workout, sets } = await prepareSession(tx, userId, session, now);
    await tx.update(manualWorkout).set(workout).where(eq(manualWorkout.id, row.workoutId));
    if (session.startedAt) {
      await tx.update(gymSession).set({ startedAt: new Date(session.startedAt) }).where(eq(gymSession.id, id));
    }
    await tx.delete(gymSet).where(eq(gymSet.sessionId, id));
    await tx.insert(gymSet).values(sets.map((set) => ({ ...set, sessionId: id })));
    return { id, day: workout.day, kcal: workout.kcal, isEstimate: workout.isEstimate };
  });
}

/** Deletes the workout, which takes the session and its sets with it. Exercises stay. */
export async function deleteGymSession(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Gym session');
  const workoutOfSession = db
    .select({ id: gymSession.workoutId })
    .from(gymSession)
    .where(and(eq(gymSession.id, id), eq(gymSession.userId, userId)));
  const rows = await db
    .delete(manualWorkout)
    .where(inArray(manualWorkout.id, workoutOfSession))
    .returning({ id: manualWorkout.id });
  if (rows.length === 0) throw new NotFoundError('Gym session');
}

export async function getGymSession(
  db: Db,
  userId: string,
  id: string,
): Promise<FinishedSession & { savedKcal: number }> {
  checkId(id, 'Gym session');
  const [row] = await db
    .select({
      id: gymSession.id,
      startedAt: gymSession.startedAt,
      name: manualWorkout.name,
      day: manualWorkout.day,
      minutes: manualWorkout.minutes,
      activity: manualWorkout.activity,
      kcal: manualWorkout.kcal,
      isEstimate: manualWorkout.isEstimate,
    })
    .from(gymSession)
    .innerJoin(manualWorkout, eq(manualWorkout.id, gymSession.workoutId))
    .where(and(eq(gymSession.id, id), eq(gymSession.userId, userId)));
  if (!row) throw new NotFoundError('Gym session');

  const sets = await db
    .select({
      exerciseId: exercise.id,
      name: exercise.name,
      kind: exercise.kind,
      weightKg: gymSet.weightKg,
      reps: gymSet.reps,
    })
    .from(gymSet)
    .innerJoin(exercise, eq(exercise.id, gymSet.exerciseId))
    .where(eq(gymSet.sessionId, row.id))
    .orderBy(asc(gymSet.exercisePosition), asc(gymSet.position));

  const exercises: SessionExercise[] = [];
  for (const { exerciseId, name, kind, weightKg, reps } of sets) {
    let entry = exercises.at(-1);
    if (entry?.exercise.id !== exerciseId) {
      entry = { exercise: { id: exerciseId, name, kind }, sets: [] };
      exercises.push(entry);
    }
    entry.sets.push({ weightKg, reps });
  }

  return {
    id: row.id,
    name: row.name,
    day: row.day,
    startedAt: row.startedAt.toISOString(),
    minutes: row.minutes,
    hard: row.activity === 'weights-hard',
    ...(row.isEstimate ? {} : { kcal: row.kcal }),
    savedKcal: row.kcal,
    exercises,
  };
}
