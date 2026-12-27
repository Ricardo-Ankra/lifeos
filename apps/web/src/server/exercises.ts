import { and, eq, ne, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { earlierBest, exercise, gymSet } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import type { GymExercise } from '@/domain/gym-book';
import { normaliseName } from '@/domain/nutrition';
import { EXERCISE_KINDS, type ExerciseKind } from '@/domain/strength';
import { isUniqueViolation, NotFoundError, parseInput, ValidationError } from './errors';
import { checkId, dayString } from './schemas';

const WEIGHT = 'Weight must be from 0 to 500 kg.';
const REPS = 'Reps must be a whole number from 1 to 200.';
const EXERCISE_NAME = 'Enter a name for each exercise.';

export const exerciseName = z
  .string({ error: EXERCISE_NAME })
  .trim()
  .max(100, 'Keep exercise names to 100 characters.')
  .refine((name) => normaliseName(name) !== '', EXERCISE_NAME);
export const exerciseKind = z.enum(EXERCISE_KINDS, { error: 'Choose weighted or bodyweight.' });
export const setSchema = z.object({
  weightKg: z.number({ error: WEIGHT }).min(0, WEIGHT).max(500, WEIGHT).nullable(),
  reps: z.number({ error: REPS }).int(REPS).min(1, REPS).max(200, REPS),
});
const fieldsSchema = z.object({ name: exerciseName, kind: exerciseKind });
const earlierBestSchema = setSchema.extend({ day: dayString });

const columns = { id: exercise.id, name: exercise.name, kind: exercise.kind };

export function checkPastDay(day: Day, now: Date): void {
  if (day > logDayFor(now)) throw new ValidationError({ day: 'Choose today or an earlier day.' });
}

async function ownedExercise(db: Db, userId: string, id: string): Promise<GymExercise> {
  checkId(id, 'Exercise');
  const [row] = await db
    .select(columns)
    .from(exercise)
    .where(and(eq(exercise.id, id), eq(exercise.userId, userId)));
  if (!row) throw new NotFoundError('Exercise');
  return row;
}

/**
 * The owner's exercise for one the phone sent: by id, then by name, else a new one. A stored name and
 * kind win. Safe inside a transaction: a clash is skipped, never raised, because an error there would
 * abort the whole transaction in Postgres.
 */
export async function ensureExercise(db: Db, userId: string, e: GymExercise): Promise<GymExercise> {
  const find = async (match: SQL) => {
    const [row] = await db.select(columns).from(exercise).where(and(eq(exercise.userId, userId), match));
    return row;
  };
  const normName = normaliseName(e.name);
  const byName = eq(exercise.normName, normName);
  const held = (await find(eq(exercise.id, e.id))) ?? (await find(byName));
  if (held) return held;

  const insert = async (values: { id?: string }) => {
    const [row] = await db
      .insert(exercise)
      .values({ ...values, userId, name: e.name.trim(), normName, kind: e.kind })
      .onConflictDoNothing()
      .returning(columns);
    return row;
  };
  // Nothing back means the name was saved meanwhile, or the id is someone else's: then take a new id.
  return (await insert({ id: e.id })) ?? (await find(byName)) ?? (await insert({})) ?? (await find(byName));
}

/** The id of the owner's exercise of this name, made if there is none. A stored name and kind win. */
export async function openExercise(db: Db, userId: string, e: { name: string; kind: ExerciseKind }): Promise<string> {
  const { name, kind } = parseInput(fieldsSchema, e);
  const normName = normaliseName(name);
  // Insert first, so two calls at once end up with the same row.
  await db.insert(exercise).values({ userId, name, normName, kind }).onConflictDoNothing();
  const [row] = await db
    .select({ id: exercise.id })
    .from(exercise)
    .where(and(eq(exercise.userId, userId), eq(exercise.normName, normName)));
  return row.id;
}

export async function updateExercise(
  db: Db,
  userId: string,
  id: string,
  e: { name: string; kind: ExerciseKind },
): Promise<void> {
  const current = await ownedExercise(db, userId, id);
  const { name, kind } = parseInput(fieldsSchema, e);
  const normName = normaliseName(name);

  const checkNameFree = async () => {
    const [clash] = await db
      .select({ name: exercise.name })
      .from(exercise)
      .where(and(eq(exercise.userId, userId), eq(exercise.normName, normName), ne(exercise.id, id)));
    if (clash) throw new ValidationError({ name: `You already have an exercise called ${clash.name}.` });
  };
  await checkNameFree();

  if (kind !== current.kind) {
    const [set] = await db.select({ id: gymSet.id }).from(gymSet).where(eq(gymSet.exerciseId, id)).limit(1);
    const [best] = await db
      .select({ id: earlierBest.id })
      .from(earlierBest)
      .where(and(eq(earlierBest.exerciseId, id), eq(earlierBest.userId, userId)))
      .limit(1);
    if (set || best) throw new ValidationError({ kind: "This exercise has sets, so its kind can't change." });
  }

  try {
    await db
      .update(exercise)
      .set({ name, normName, kind })
      .where(and(eq(exercise.id, id), eq(exercise.userId, userId)));
  } catch (err) {
    // The name was taken after the check above.
    if (isUniqueViolation(err)) await checkNameFree();
    throw err;
  }
}

export async function addEarlierBest(
  db: Db,
  userId: string,
  exerciseId: string,
  b: { weightKg: number | null; reps: number; day: Day },
  now: Date,
): Promise<void> {
  const held = await ownedExercise(db, userId, exerciseId);
  const { weightKg, reps, day } = parseInput(earlierBestSchema, b);
  checkPastDay(day, now);
  if (held.kind === 'weighted' && weightKg === null) {
    throw new ValidationError({ weightKg: `Enter a weight for ${held.name}.` });
  }
  await db.insert(earlierBest).values({ userId, exerciseId, weightKg, reps, day });
}

export async function deleteEarlierBest(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Earlier best');
  const rows = await db
    .delete(earlierBest)
    .where(and(eq(earlierBest.id, id), eq(earlierBest.userId, userId)))
    .returning({ id: earlierBest.id });
  if (rows.length === 0) throw new NotFoundError('Earlier best');
}
