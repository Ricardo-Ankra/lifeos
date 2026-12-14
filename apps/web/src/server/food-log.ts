import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { foodLog } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { kjToKcal, type EnergyUnit } from '@/domain/energy';
import { NotFoundError, ValidationError, zodFields } from './errors';
import { checkDay, checkId, dayString, dayTooFarAhead, FUTURE_DAY_MESSAGE, macro } from './schemas';

export { NotFoundError, ValidationError } from './errors';

export type FoodInput = {
  name: string;
  value: number;
  unit: EnergyUnit;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  day?: Day;
};

const MAX_KCAL = 10_000;
const VALUE_MESSAGE = 'Enter an amount above 0, up to 10,000 kcal (or the kJ equivalent).';

const foodSchema = z.object({
  name: z
    .string({ error: 'Enter a name.' })
    .trim()
    .min(1, 'Enter a name.')
    .max(200, 'Keep the name to 200 characters.'),
  value: z.number({ error: VALUE_MESSAGE }).finite(VALUE_MESSAGE).gt(0, VALUE_MESSAGE),
  unit: z.enum(['kcal', 'kj'], { error: 'Choose kcal or kJ.' }),
  proteinG: macro('Protein').optional(),
  carbsG: macro('Carbs').optional(),
  fatG: macro('Fat').optional(),
  day: dayString.optional(),
});

function prepare(input: FoodInput, now: Date) {
  const result = foodSchema.safeParse(input);
  const fields: Record<string, string> = result.success ? {} : zodFields(result.error);
  const data = result.success ? result.data : null;
  // Cross-field checks run on the raw input too, so every problem is reported together.
  if (!fields.value && !fields.unit) {
    const kcal = input.unit === 'kj' ? kjToKcal(input.value) : input.value;
    if (kcal > MAX_KCAL) fields.value = VALUE_MESSAGE;
  }
  if (!fields.day && input.day && dayTooFarAhead(input.day, now)) {
    fields.day = FUTURE_DAY_MESSAGE;
  }
  if (Object.keys(fields).length > 0 || !data) throw new ValidationError(fields);
  return {
    name: data.name,
    kcal: data.unit === 'kj' ? kjToKcal(data.value) : data.value,
    enteredUnit: data.unit,
    enteredValue: data.value,
    proteinG: data.proteinG ?? null,
    carbsG: data.carbsG ?? null,
    fatG: data.fatG ?? null,
    day: data.day,
  };
}

export async function addFoodEntry(
  db: Db,
  userId: string,
  input: FoodInput,
  now: Date,
): Promise<{ id: string; day: Day }> {
  const { day: given, ...data } = prepare(input, now);
  const day = given ?? logDayFor(now);
  const [row] = await db
    .insert(foodLog)
    .values({ userId, day, loggedAt: now, source: 'manual', ...data })
    .returning({ id: foodLog.id });
  return { id: row.id, day };
}

export async function updateFoodEntry(
  db: Db,
  userId: string,
  id: string,
  input: FoodInput & { day: Day },
  now: Date = new Date(),
): Promise<void> {
  checkId(id, 'Food entry');
  const { day, ...data } = prepare(input, now);
  const rows = await db
    .update(foodLog)
    .set({ ...data, day, updatedAt: new Date() })
    .where(and(eq(foodLog.id, id), eq(foodLog.userId, userId)))
    .returning({ id: foodLog.id });
  if (rows.length === 0) throw new NotFoundError('Food entry');
}

export async function deleteFoodEntry(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Food entry');
  const rows = await db
    .delete(foodLog)
    .where(and(eq(foodLog.id, id), eq(foodLog.userId, userId)))
    .returning({ id: foodLog.id });
  if (rows.length === 0) throw new NotFoundError('Food entry');
}

export async function listFood(db: Db, userId: string, day: Day) {
  checkDay(day);
  return db
    .select()
    .from(foodLog)
    .where(and(eq(foodLog.userId, userId), eq(foodLog.day, day)))
    .orderBy(asc(foodLog.loggedAt));
}
