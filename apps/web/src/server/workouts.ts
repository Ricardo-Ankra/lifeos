import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { gymSession, manualWorkout, timedSession, weighIn } from '@/db/schema';
import { ACTIVITIES, activityOf, estimateWorkoutKcal } from '@/domain/activities';
import { logDayFor, type Day } from '@/domain/dates';
import { currentWeight } from '@/domain/targets';
import {
  KCAL_MESSAGE,
  MAX_KCAL,
  MAX_MINUTES,
  MINUTES_MESSAGE,
  MIN_MINUTES,
  NAME_OR_ACTIVITY_MESSAGE,
  NO_WEIGHT_MESSAGE,
  TOO_LONG_MESSAGE,
  WHOLE_MINUTES_MESSAGE,
} from '@/domain/workout-limits';
import { NotFoundError, ValidationError, zodFields } from './errors';
import { tickOffMatching } from './plan-ticks';
import { getProfile } from './profile';
import { checkDay, checkId, dayString, dayTooFarAhead, FUTURE_DAY_MESSAGE, numberIn } from './schemas';

export { NotFoundError, ValidationError } from './errors';

/** `kcal` left out asks for an estimate, which needs an `activity`. With an activity, a blank name becomes its label. */
export type WorkoutInput = { name: string; kcal?: number; minutes: number; activity?: string; day?: Day };

const workoutSchema = z.object({
  name: z
    .string({ error: 'Enter a name.' })
    .trim()
    .max(200, 'Keep the name to 200 characters.')
    .refine((name) => !name.includes('\0'), 'Enter a name.'),
  kcal: numberIn(0, MAX_KCAL, KCAL_MESSAGE).optional(),
  minutes: numberIn(MIN_MINUTES, MAX_MINUTES, MINUTES_MESSAGE).int(WHOLE_MINUTES_MESSAGE),
  day: dayString.optional(),
});

/** The row a workout would be saved as, with its energy estimated when none was typed. */
export async function prepareWorkout(db: Db, userId: string, input: WorkoutInput, now: Date) {
  const result = workoutSchema.safeParse(input);
  const fields: Record<string, string> = result.success ? {} : zodFields(result.error);
  const data = result.success ? result.data : null;
  if (!fields.day && input.day && dayTooFarAhead(input.day, now)) fields.day = FUTURE_DAY_MESSAGE;
  const activity = activityOf(input.activity ?? null);
  if (input.activity !== undefined && input.activity !== '' && !activity) {
    fields.form = 'Choose an activity from the list.';
  } else if (!activity) {
    if (!fields.name && !input.name.trim()) fields.name = NAME_OR_ACTIVITY_MESSAGE;
    if (input.kcal === undefined) fields.kcal = 'Enter the energy, or choose an activity to estimate it.';
  }
  if (Object.keys(fields).length > 0 || !data) throw new ValidationError(fields);

  const day = data.day ?? logDayFor(now);
  // A name that is blank or only an activity's label follows the activity, so changing one changes the other.
  const ownName = data.name !== '' && !ACTIVITIES.some((a) => a.label === data.name);
  const row = {
    day,
    name: activity && !ownName ? activity.label : data.name,
    minutes: data.minutes,
    activity: activity?.key ?? null,
  };
  if (data.kcal !== undefined || !activity) return { ...row, kcal: data.kcal ?? 0, isEstimate: false };

  const weightKg = await weightOn(db, userId, day);
  if (weightKg === null) {
    throw new ValidationError({ kcal: NO_WEIGHT_MESSAGE });
  }
  const kcal = estimateWorkoutKcal({ activity: activity.key, weightKg, minutes: data.minutes });
  if (kcal > MAX_KCAL) {
    throw new ValidationError({ minutes: TOO_LONG_MESSAGE });
  }
  return { ...row, kcal, isEstimate: true };
}

type Weight = { day: Day; weightKg: number };

async function readWeights(db: Db, userId: string): Promise<Weight[]> {
  return db
    .select({ day: weighIn.day, weightKg: weighIn.weightKg })
    .from(weighIn)
    .where(eq(weighIn.userId, userId));
}

const weightBy = (day: Day, weights: Weight[], startWeightKg: number | null) =>
  currentWeight(
    weights.filter((w) => w.day <= day),
    startWeightKg,
  );

/**
 * Reads the weigh-ins once. Gives the latest one on or before a day, or else the starting weight. Not for use in a
 * transaction, whose one connection takes one query at a time.
 */
export async function weightsByDay(db: Db, userId: string): Promise<(day: Day) => number | null> {
  const [weights, { startWeightKg }] = await Promise.all([readWeights(db, userId), getProfile(db, userId)]);
  return (day) => weightBy(day, weights, startWeightKg);
}

/** One read after the other, as a gym session and Mark done are saved in a transaction. */
async function weightOn(db: Db, userId: string, day: Day): Promise<number | null> {
  const weights = await readWeights(db, userId);
  const { startWeightKg } = await getProfile(db, userId);
  return weightBy(day, weights, startWeightKg);
}

/** Saves a workout, and ticks off a plan of its day that it matches. */
export async function addWorkout(
  db: Db,
  userId: string,
  input: WorkoutInput,
  now: Date,
): Promise<{ id: string; day: Day }> {
  const data = await prepareWorkout(db, userId, input, now);
  return db.transaction(async (tx) => {
    const [{ id }] = await tx
      .insert(manualWorkout)
      .values({ userId, ...data })
      .returning({ id: manualWorkout.id });
    await tickOffMatching(tx, userId, { id, ...data });
    return { id, day: data.day };
  });
}

export async function updateWorkout(
  db: Db,
  userId: string,
  id: string,
  input: WorkoutInput & { day: Day },
  now: Date = new Date(),
): Promise<void> {
  checkId(id, 'Workout');
  const data = await prepareWorkout(db, userId, input, now);
  const rows = await db
    .update(manualWorkout)
    .set(data)
    .where(and(eq(manualWorkout.id, id), eq(manualWorkout.userId, userId)))
    .returning({ id: manualWorkout.id });
  if (rows.length === 0) throw new NotFoundError('Workout');
}

export async function deleteWorkout(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Workout');
  const rows = await db
    .delete(manualWorkout)
    .where(and(eq(manualWorkout.id, id), eq(manualWorkout.userId, userId)))
    .returning({ id: manualWorkout.id });
  if (rows.length === 0) throw new NotFoundError('Workout');
}

export async function listWorkouts(db: Db, userId: string, day: Day) {
  checkDay(day);
  return db
    .select({
      ...getTableColumns(manualWorkout),
      gymSessionId: gymSession.id,
      startedAt: gymSession.startedAt,
      timed: sql<boolean>`${timedSession.workoutId} is not null`,
    })
    .from(manualWorkout)
    .leftJoin(gymSession, eq(gymSession.workoutId, manualWorkout.id))
    .leftJoin(timedSession, eq(timedSession.workoutId, manualWorkout.id))
    .where(and(eq(manualWorkout.userId, userId), eq(manualWorkout.day, day)))
    .orderBy(asc(manualWorkout.createdAt));
}
