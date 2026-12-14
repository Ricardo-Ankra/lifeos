import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { weighIn } from '@/db/schema';
import type { Day } from '@/domain/dates';
import type { WeighIn } from '@/domain/targets';
import { NotFoundError, parseInput } from './errors';
import { dayString, numberIn } from './schemas';

export { NotFoundError, ValidationError } from './errors';

const weighInSchema = z.object({
  day: dayString,
  weightKg: numberIn(30, 300, 'Weight must be from 30 to 300 kg.'),
});

export async function upsertWeighIn(
  db: Db,
  userId: string,
  day: Day,
  weightKg: number,
): Promise<void> {
  const data = parseInput(weighInSchema, { day, weightKg });
  await db
    .insert(weighIn)
    .values({ userId, ...data })
    .onConflictDoUpdate({
      target: [weighIn.userId, weighIn.day],
      set: { weightKg: data.weightKg },
    });
}

export async function deleteWeighIn(db: Db, userId: string, id: string): Promise<void> {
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
  return db
    .select({ id: weighIn.id, day: weighIn.day, weightKg: weighIn.weightKg })
    .from(weighIn)
    .where(and(eq(weighIn.userId, userId), gte(weighIn.day, fromDay), lte(weighIn.day, toDay)))
    .orderBy(asc(weighIn.day));
}
