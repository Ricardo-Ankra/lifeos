import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { manualWorkout, weeklyNumber } from '@/db/schema';
import type { TrainingRecord } from '@/domain/consistency';
import { logDayFor, weekStartOf } from '@/domain/dates';
import { ValidationError } from './errors';
import { numberIn } from './schemas';

const MESSAGE = 'Choose a whole number from 1 to 14.';
const perWeekSchema = numberIn(1, 14, MESSAGE).int(MESSAGE).nullable();

/** Every weekly number set, and the day of every logged workout, a gym session's included. */
export async function loadTrainingRecord(db: Db, userId: string): Promise<TrainingRecord> {
  const [changes, workouts] = await Promise.all([
    db
      .select({ weekStart: weeklyNumber.weekStart, perWeek: weeklyNumber.perWeek })
      .from(weeklyNumber)
      .where(eq(weeklyNumber.userId, userId)),
    db.select({ day: manualWorkout.day }).from(manualWorkout).where(eq(manualWorkout.userId, userId)),
  ]);
  return { changes, days: workouts.map((w) => w.day) };
}

/**
 * Sets the weekly number from the current week on, or removes it with null. Finished weeks keep
 * theirs, and a second change in one week replaces the first.
 */
export async function setWeeklyNumber(db: Db, userId: string, perWeek: number | null, now: Date): Promise<void> {
  const parsed = perWeekSchema.safeParse(perWeek);
  if (!parsed.success) throw new ValidationError({ perWeek: MESSAGE });
  const weekStart = weekStartOf(logDayFor(now));
  await db
    .insert(weeklyNumber)
    .values({ userId, weekStart, perWeek: parsed.data })
    .onConflictDoUpdate({ target: [weeklyNumber.userId, weeklyNumber.weekStart], set: { perWeek: parsed.data } });
}
