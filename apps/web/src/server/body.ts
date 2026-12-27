import { and, eq, lte } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { weighIn } from '@/db/schema';
import { addDays, ageOn, type Day } from '@/domain/dates';
import { baselineBurn, restingBurn } from '@/domain/energy';
import { averageBodyFat, latestWeighIn, safetyFloor } from '@/domain/targets';
import { getProfile, type ProfileRow } from './profile';

export type Missing = 'sex' | 'birthDate' | 'heightCm' | 'weight' | 'goal';

export type Body = {
  status: 'ok';
  profile: ProfileRow;
  weightKg: number;
  /** Null when the weight is the starting weight from Settings. */
  weighedOn: Day | null;
  heightCm: number;
  bmrKcal: number;
  baselineKcal: number;
  floorKcal: number;
};

/** Weight, burn and minimum for a week, from the weigh-ins up to its Sunday. */
export async function loadBody(
  db: Db,
  userId: string,
  weekStart: Day,
): Promise<Body | { status: 'incomplete'; missing: Missing[] }> {
  const weekEnd = addDays(weekStart, 6);
  const profile = await getProfile(db, userId);
  const weighIns = await db
    .select({ day: weighIn.day, weightKg: weighIn.weightKg, bodyFatPct: weighIn.bodyFatPct })
    .from(weighIn)
    .where(and(eq(weighIn.userId, userId), lte(weighIn.day, weekEnd)));
  const latest = latestWeighIn(weighIns);
  const weightKg = latest?.weightKg ?? profile.startWeightKg;
  const { sex, birthDate, heightCm } = profile;

  if (sex === null || birthDate === null || heightCm === null || weightKg === null) {
    const missing: Missing[] = [];
    if (sex === null) missing.push('sex');
    if (birthDate === null) missing.push('birthDate');
    if (heightCm === null) missing.push('heightCm');
    if (weightKg === null) missing.push('weight');
    return { status: 'incomplete', missing };
  }

  const bmrKcal = restingBurn({
    sex,
    weightKg,
    heightCm,
    age: ageOn(birthDate, weekStart),
    bodyFatPct: averageBodyFat(weighIns, weekEnd),
  });
  return {
    status: 'ok',
    profile,
    weightKg,
    weighedOn: latest?.day ?? null,
    heightCm,
    bmrKcal,
    baselineKcal: baselineBurn(bmrKcal),
    floorKcal: safetyFloor({ sex, bmrKcal, ownerFloorKcal: profile.ownerFloorKcal }),
  };
}
