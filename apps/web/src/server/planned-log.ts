import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { manualWorkout } from '@/db/schema';
import { logDayFor } from '@/domain/dates';
import type { DoneWorkout } from '@/domain/planned-workouts';
import { isUniqueViolation, NotFoundError, parseInput, ValidationError } from './errors';
import { lockPlan, tickOffHeld } from './plan-ticks';
import { checkDay, checkRecord } from './schemas';
import { prepareWorkout } from './workouts';

const TOO_EARLY_MESSAGE = 'You can mark a workout done on its day or later.';
const STARTED_MESSAGE = 'Delete the session from its own screen.';
const INVALID_ID_MESSAGE = 'That workout has an invalid id.';

const idSchema = z.object({ workoutId: z.uuid(INVALID_ID_MESSAGE) });

async function isSaved(db: Db, userId: string, workoutId: string): Promise<boolean> {
  const rows = await db
    .select({ id: manualWorkout.id })
    .from(manualWorkout)
    .where(and(eq(manualWorkout.id, workoutId), eq(manualWorkout.userId, userId)));
  return rows.length > 0;
}

/**
 * Saves the workout and ticks off its plan, together. Safe to repeat: one already saved is the answer, and so is
 * the workout of a plan already done. A plan that has gone leaves an ordinary workout.
 */
export async function markWorkoutDone(
  db: Db,
  userId: string,
  input: DoneWorkout,
  now: Date,
): Promise<{ workoutId: string }> {
  checkRecord(input);
  const { workoutId } = parseInput(idSchema, input);
  if (await isSaved(db, userId, workoutId)) return { workoutId };
  try {
    return await db.transaction(async (tx) => {
      const held = await lockPlan(tx, userId, input.plannedId);
      if (held?.done) return { workoutId: held.done.workoutId };

      const day = checkDay(input.day);
      if (day > logDayFor(now)) throw new ValidationError({ form: TOO_EARLY_MESSAGE });
      const { name, minutes, kcal, activity } = input;
      const workout = await prepareWorkout(tx, userId, { name, minutes, kcal, activity: activity ?? undefined, day }, now);
      // The name is kept as sent: a planned session may be named after an activity it is not.
      await tx.insert(manualWorkout).values({ ...workout, id: workoutId, userId, name: name.trim() || workout.name });
      if (held) await tickOffHeld(tx, userId, held.plan, workoutId, 'marked');
      return { workoutId };
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // The same workout, saved by a request that was in flight at the same time.
    if (await isSaved(db, userId, workoutId)) return { workoutId };
    throw new ValidationError({ workoutId: INVALID_ID_MESSAGE });
  }
}

/** Puts a plan back to not done, by the way it was ticked off (section 5.5). */
export async function undoWorkoutDone(db: Db, userId: string, plannedId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const held = await lockPlan(tx, userId, plannedId);
    if (!held) throw new NotFoundError('Planned workout');
    if (!held.done) return;
    const { workoutId, link } = held.done;
    if (link === 'started') throw new ValidationError({ form: STARTED_MESSAGE });
    const linked = and(eq(manualWorkout.id, workoutId), eq(manualWorkout.userId, userId));
    if (link === 'marked') await tx.delete(manualWorkout).where(linked);
    else await tx.update(manualWorkout).set({ plannedWorkoutId: null, planLink: null }).where(linked);
  });
}
