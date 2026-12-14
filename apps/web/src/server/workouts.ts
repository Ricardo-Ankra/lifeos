import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { manualWorkout } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { NotFoundError, ValidationError, zodFields } from './errors';
import { checkDay, checkId, dayString, dayTooFarAhead, FUTURE_DAY_MESSAGE, numberIn } from './schemas';

export { NotFoundError, ValidationError } from './errors';

export type WorkoutInput = { name: string; kcal: number; minutes: number; day?: Day };

const workoutSchema = z.object({
  name: z
    .string({ error: 'Enter a name.' })
    .trim()
    .min(1, 'Enter a name.')
    .max(200, 'Keep the name to 200 characters.'),
  kcal: numberIn(0, 5000, 'Calories burned must be from 0 to 5,000 kcal.'),
  minutes: numberIn(1, 1440, 'Duration must be from 1 to 1,440 minutes.').int(
    'Duration must be a whole number of minutes.',
  ),
  day: dayString.optional(),
});

function prepare(input: WorkoutInput, now: Date) {
  const result = workoutSchema.safeParse(input);
  const fields: Record<string, string> = result.success ? {} : zodFields(result.error);
  const data = result.success ? result.data : null;
  if (!fields.day && input.day && dayTooFarAhead(input.day, now)) fields.day = FUTURE_DAY_MESSAGE;
  if (Object.keys(fields).length > 0 || !data) throw new ValidationError(fields);
  return data;
}

export async function addWorkout(
  db: Db,
  userId: string,
  input: WorkoutInput,
  now: Date,
): Promise<{ id: string; day: Day }> {
  const { day: given, ...data } = prepare(input, now);
  const day = given ?? logDayFor(now);
  const [row] = await db
    .insert(manualWorkout)
    .values({ userId, day, ...data })
    .returning({ id: manualWorkout.id });
  return { id: row.id, day };
}

export async function updateWorkout(
  db: Db,
  userId: string,
  id: string,
  input: WorkoutInput & { day: Day },
  now: Date = new Date(),
): Promise<void> {
  checkId(id, 'Workout');
  const data = prepare(input, now);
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
    .select()
    .from(manualWorkout)
    .where(and(eq(manualWorkout.userId, userId), eq(manualWorkout.day, day)))
    .orderBy(asc(manualWorkout.createdAt));
}
