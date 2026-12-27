import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { weighIn } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { leanKg, type WeighIn } from '@/domain/targets';
import { NotFoundError, ValidationError, zodFields } from './errors';
import { checkDay, checkId, dayString, numberIn } from './schemas';

export { NotFoundError, ValidationError } from './errors';

const weighInSchema = z.object({
  day: dayString,
  weightKg: numberIn(30, 300, 'Weight must be from 30 to 300 kg.'),
});

const readingsSchema = z.object({
  bodyFatPct: numberIn(3, 60, 'Body fat must be from 3 to 60%.').optional(),
  muscleKg: numberIn(10, 70, 'Muscle must be from 10 to 70 kg.').optional(),
});

const FUTURE_WEIGH_IN_MESSAGE = "A weigh-in can't be in the future.";

/** Saves the day's weight. A reading left out keeps the one already stored for that day. */
export async function upsertWeighIn(
  db: Db,
  userId: string,
  day: Day,
  weightKg: number,
  now: Date = new Date(),
  readings: { bodyFatPct?: number; muscleKg?: number } = {},
): Promise<void> {
  const result = weighInSchema.safeParse({ day, weightKg });
  const readingsResult = readingsSchema.safeParse(readings);
  const fields = {
    ...(result.success ? {} : zodFields(result.error)),
    ...(readingsResult.success ? {} : zodFields(readingsResult.error)),
  };
  const futureDay = !('day' in fields) && day > logDayFor(now);
  if (futureDay) Object.assign(fields, { day: FUTURE_WEIGH_IN_MESSAGE });
  if (!result.success || !readingsResult.success || futureDay) throw new ValidationError(fields);
  const data = result.data;
  const [stored] = await db
    .select({ bodyFatPct: weighIn.bodyFatPct, muscleKg: weighIn.muscleKg })
    .from(weighIn)
    .where(and(eq(weighIn.userId, userId), eq(weighIn.day, data.day)));
  const bodyFatPct = readingsResult.data.bodyFatPct ?? stored?.bodyFatPct ?? null;
  const muscleKg = readingsResult.data.muscleKg ?? stored?.muscleKg ?? null;
  if (bodyFatPct !== null && muscleKg !== null) {
    const lean = leanKg({ weightKg: data.weightKg, bodyFatPct });
    if (muscleKg >= lean) {
      throw new ValidationError({
        muscleKg: `Muscle must be less than your lean mass (${Math.round(lean * 10) / 10} kg).`,
      });
    }
  }
  await db
    .insert(weighIn)
    .values({ userId, ...data, bodyFatPct, muscleKg })
    .onConflictDoUpdate({
      target: [weighIn.userId, weighIn.day],
      set: { weightKg: data.weightKg, bodyFatPct, muscleKg },
    });
}

export async function deleteWeighIn(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Weigh-in');
  const rows = await db
    .delete(weighIn)
    .where(and(eq(weighIn.id, id), eq(weighIn.userId, userId)))
    .returning({ id: weighIn.id });
  if (rows.length === 0) throw new NotFoundError('Weigh-in');
}

export async function listWeighIns(
  db: Db,
  userId: string,
  fromDay: Day,
  toDay: Day,
): Promise<(WeighIn & { id: string })[]> {
  checkDay(fromDay, 'fromDay');
  checkDay(toDay, 'toDay');
  return db
    .select({
      id: weighIn.id,
      day: weighIn.day,
      weightKg: weighIn.weightKg,
      bodyFatPct: weighIn.bodyFatPct,
      muscleKg: weighIn.muscleKg,
    })
    .from(weighIn)
    .where(and(eq(weighIn.userId, userId), gte(weighIn.day, fromDay), lte(weighIn.day, toDay)))
    .orderBy(asc(weighIn.day));
}
