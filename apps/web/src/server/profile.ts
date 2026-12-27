import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { profile, weighIn } from '@/db/schema';
import { addDays, ageOn, localDay, logDayFor, weekStartOf } from '@/domain/dates';
import { restingBurn, type EnergyUnit, type Sex } from '@/domain/energy';
import { averageBodyFat, checkGoal, currentWeight, minOwnerFloor } from '@/domain/targets';
import { ValidationError, zodFields } from './errors';
import { dayString, macro, numberIn } from './schemas';

export { NotFoundError, ValidationError } from './errors';

export type ProfileRow = typeof profile.$inferSelect;

export type ProfileInput = {
  sex: Sex;
  birthDate: string;
  heightCm: number;
  startWeightKg: number;
  goalKgPerWeek: number;
  ownerFloorKcal: number | null;
  proteinG: number | null;
  fatG: number | null;
  carbsG: number | null;
  energyUnit: EnergyUnit;
};

const GOAL_MESSAGE = 'Choose a goal from 0.25 to 1.0 kg a week.';
const FLOOR_MAX = 4000;

const profileSchema = z.object({
  sex: z.enum(['male', 'female'], { error: 'Choose male or female.' }),
  birthDate: dayString,
  heightCm: numberIn(100, 250, 'Height must be from 100 to 250 cm.'),
  startWeightKg: numberIn(30, 300, 'Weight must be from 30 to 300 kg.'),
  goalKgPerWeek: z.number({ error: GOAL_MESSAGE }).finite(GOAL_MESSAGE),
  ownerFloorKcal: z
    .number({ error: 'Enter a whole number of kcal, or leave it empty.' })
    .int('Enter a whole number of kcal, or leave it empty.')
    .max(FLOOR_MAX, `The floor can be at most ${FLOOR_MAX.toLocaleString('en-US')} kcal.`)
    .nullable(),
  proteinG: macro('Protein').int('Protein must be a whole number of grams.').nullable(),
  fatG: macro('Fat').int('Fat must be a whole number of grams.').nullable(),
  carbsG: macro('Carbs').int('Carbs must be a whole number of grams.').nullable(),
  energyUnit: z.enum(['kcal', 'kj'], { error: 'Choose kcal or kJ.' }),
});

export async function getProfile(db: Db, userId: string): Promise<ProfileRow> {
  // Read-only when the row exists, so viewing a page never writes.
  const [existing] = await db.select().from(profile).where(eq(profile.userId, userId));
  if (existing) return existing;
  await db.insert(profile).values({ userId }).onConflictDoNothing();
  const [row] = await db.select().from(profile).where(eq(profile.userId, userId));
  return row;
}

export async function saveProfile(
  db: Db,
  userId: string,
  input: ProfileInput,
  now: Date,
): Promise<{ goalWarning: boolean }> {
  // Collect every field problem at once so the form can show them together.
  const result = profileSchema.safeParse(input);
  const fields: Record<string, string> = result.success ? {} : zodFields(result.error);
  const data = result.success ? result.data : null;

  const birthDate = typeof input.birthDate === 'string' && !fields.birthDate ? input.birthDate : null;
  const today = localDay(now);
  if (birthDate) {
    const age = ageOn(birthDate, today);
    if (age < 16 || age > 100) fields.birthDate = 'Age must be from 16 to 100 years.';
  }

  const weighIns = await db
    .select({ day: weighIn.day, weightKg: weighIn.weightKg, bodyFatPct: weighIn.bodyFatPct })
    .from(weighIn)
    .where(eq(weighIn.userId, userId));
  const startWeight = fields.startWeightKg ? null : input.startWeightKg;
  const weight = currentWeight(weighIns, startWeight);

  let goalWarning = false;
  if (!fields.goalKgPerWeek && weight !== null) {
    const goal = checkGoal(input.goalKgPerWeek, weight);
    if (!goal.ok) fields.goalKgPerWeek = GOAL_MESSAGE;
    goalWarning = goal.warning;
  }

  if (
    data &&
    data.ownerFloorKcal !== null &&
    !fields.birthDate &&
    !fields.heightCm &&
    weight !== null
  ) {
    const bmrKcal = restingBurn({
      sex: data.sex,
      weightKg: weight,
      heightCm: data.heightCm,
      age: ageOn(data.birthDate, today),
      bodyFatPct: averageBodyFat(weighIns, addDays(weekStartOf(logDayFor(now)), 6)),
    });
    const min = Math.ceil(minOwnerFloor(data.sex, bmrKcal));
    if (data.ownerFloorKcal < min) {
      fields.ownerFloorKcal = `The floor cannot be below ${min.toLocaleString('en-US')} kcal, the safe minimum for you.`;
    }
  }

  if (Object.keys(fields).length > 0 || !data) throw new ValidationError(fields);

  await db.insert(profile).values({ userId }).onConflictDoNothing();
  await db
    .update(profile)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(profile.userId, userId));
  return { goalWarning };
}
