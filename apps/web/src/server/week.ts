import { and, eq, gt, gte, lte } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, manualWorkout, planWeek, weighIn } from '@/db/schema';
import { addDays, ageOn, logDayFor, weekDays, weekStartOf, type Day } from '@/domain/dates';
import { baselineBurn, bmr, formatEnergy, type EnergyUnit } from '@/domain/energy';
import { computeDayMacros, type DayMacros } from '@/domain/macros';
import { computeWeekForecast, splitShortfall, type WeekForecast } from '@/domain/forecast';
import { currentWeight, defaultMacros, safetyFloor, weeklyTargetDeficit } from '@/domain/targets';
import { listDayRatings } from './day-ratings';
import { ValidationError } from './errors';
import { ownerPlannedForForecast } from './plan';
import { getProfile } from './profile';
import { checkWeekStart } from './schemas';

export { NotFoundError, ValidationError } from './errors';

type Missing = 'sex' | 'birthDate' | 'heightCm' | 'weight';

export type WeekResult =
  | { status: 'incomplete'; missing: Missing[] }
  | {
      status: 'ok';
      forecast: WeekForecast;
      bmrKcal: number;
      macros: { proteinG: number; fatG: number; carbsG: number };
      /** Macros eaten and committed per day, Monday first. */
      macroDays: DayMacros[];
      energyUnit: EnergyUnit;
      carryNote: string | null;
      /** The carry counted this week; 0 when none, or when the owner undid it. */
      carryInKcal: number;
      /** A carry into this week the owner undid, which can be put back; else 0. */
      undoneCarryKcal: number;
    };

type Built = Extract<WeekResult, { status: 'ok' }>;

async function build(
  db: Db,
  userId: string,
  weekStart: Day,
  now: Date,
): Promise<Built | { status: 'incomplete'; missing: Missing[] }> {
  const weekEnd = addDays(weekStart, 6);
  const profile = await getProfile(db, userId);

  const weighIns = await db
    .select({ day: weighIn.day, weightKg: weighIn.weightKg })
    .from(weighIn)
    .where(and(eq(weighIn.userId, userId), lte(weighIn.day, weekEnd)));
  const weight = currentWeight(weighIns, profile.startWeightKg);

  const missing: Missing[] = [];
  if (profile.sex === null) missing.push('sex');
  if (profile.birthDate === null) missing.push('birthDate');
  if (profile.heightCm === null) missing.push('heightCm');
  if (weight === null) missing.push('weight');
  if (
    missing.length > 0 ||
    profile.sex === null ||
    profile.birthDate === null ||
    profile.heightCm === null ||
    weight === null
  ) {
    return { status: 'incomplete', missing };
  }

  const bmrKcal = bmr({
    sex: profile.sex,
    weightKg: weight,
    heightCm: profile.heightCm,
    age: ageOn(profile.birthDate, weekStart),
  });
  const baselineKcal = baselineBurn(bmrKcal);
  const floorKcal = safetyFloor({
    sex: profile.sex,
    bmrKcal,
    ownerFloorKcal: profile.ownerFloorKcal,
  });

  const [plan] = await db
    .select()
    .from(planWeek)
    .where(and(eq(planWeek.userId, userId), eq(planWeek.weekStart, weekStart)));
  const storedCarry = plan?.carryInKcal ?? 0;
  const carryOff = plan?.carryOff ?? false;
  const carryInKcal = carryOff ? 0 : storedCarry;

  const food = await db
    .select({
      day: foodLog.day,
      kcal: foodLog.kcal,
      proteinG: foodLog.proteinG,
      carbsG: foodLog.carbsG,
      fatG: foodLog.fatG,
    })
    .from(foodLog)
    .where(and(eq(foodLog.userId, userId), gte(foodLog.day, weekStart), lte(foodLog.day, weekEnd)));
  const planned = await ownerPlannedForForecast(db, userId, weekStart);
  const workouts = await db
    .select({ day: manualWorkout.day, kcal: manualWorkout.kcal, minutes: manualWorkout.minutes })
    .from(manualWorkout)
    .where(
      and(
        eq(manualWorkout.userId, userId),
        gte(manualWorkout.day, weekStart),
        lte(manualWorkout.day, weekEnd),
      ),
    );

  const ratings = await listDayRatings(db, userId, weekStart, weekEnd);

  const forecast = computeWeekForecast({
    weekStart,
    now,
    baselineKcal,
    floorKcal,
    goalDeficitKcal: weeklyTargetDeficit(profile.goalKgPerWeek, 0),
    carryInKcal,
    days: weekDays(weekStart).map((day) => ({
      day,
      food: food.filter((f) => f.day === day).map((f) => ({ kcal: f.kcal })),
      planned: planned.filter((p) => p.day === day).map((p) => ({ kcal: p.kcal, slot: p.slot, skipped: p.skipped })),
      exercise: workouts
        .filter((w) => w.day === day)
        .map((w) => ({ kcal: w.kcal, hours: w.minutes / 60 })),
      rating: ratings.get(day) ?? null,
    })),
  });

  const macroDays = computeDayMacros(
    weekDays(weekStart).map((day) => ({
      day,
      food: food.filter((f) => f.day === day),
      planned: planned
        .filter((p) => p.day === day)
        .map((p) => ({ slot: p.slot, skipped: p.skipped, nutrition: p.nutrition })),
    })),
    now,
  );

  const defaults = defaultMacros(weight, forecast.dailyTarget.intake);
  return {
    status: 'ok',
    forecast,
    bmrKcal,
    macroDays,
    macros: {
      proteinG: profile.proteinG ?? defaults.proteinG,
      fatG: profile.fatG ?? defaults.fatG,
      carbsG: profile.carbsG ?? defaults.carbsG,
    },
    energyUnit: profile.energyUnit,
    // The note is about what this carry dropped, so it goes when the carry does.
    carryNote: carryOff ? null : (plan?.carryNote ?? null),
    carryInKcal,
    undoneCarryKcal: carryOff ? storedCarry : 0,
  };
}

export async function loadWeekForecast(
  db: Db,
  userId: string,
  weekStart: Day,
  now: Date,
): Promise<WeekResult> {
  const built = await build(db, userId, checkWeekStart(weekStart), now);
  if (built.status === 'incomplete') return built;
  return {
    status: 'ok',
    forecast: built.forecast,
    bmrKcal: built.bmrKcal,
    macros: built.macros,
    macroDays: built.macroDays,
    energyUnit: built.energyUnit,
    carryNote: built.carryNote,
    carryInKcal: built.carryInKcal,
    undoneCarryKcal: built.undoneCarryKcal,
  };
}

/**
 * Carries this week's unreachable shortfall into next week's plan. Writes absolute
 * values (not increments), so running it again gives the same result.
 */
export async function carryShortfall(
  db: Db,
  userId: string,
  weekStart: Day,
  now: Date,
): Promise<{ carried: number; dropped: number }> {
  checkWeekStart(weekStart);
  // The button was drawn for one week; if the week has since closed (or has not begun),
  // carrying would move a shortfall that no longer matches what the owner saw.
  if (weekStart !== weekStartOf(logDayFor(now))) {
    throw new ValidationError({ weekStart: 'That week has closed, so nothing was carried.' });
  }
  const built = await build(db, userId, weekStart, now);
  if (built.status === 'incomplete') {
    throw new ValidationError({ profile: 'Complete your profile before carrying a shortfall.' });
  }
  const { carryable, dropped } = splitShortfall(built.forecast.shortfall, built.carryInKcal);
  const carried = Math.round(carryable);
  const droppedRounded = Math.round(dropped);
  if (carried === 0 && droppedRounded === 0) return { carried: 0, dropped: 0 };
  const carryNote =
    droppedRounded > 0
      ? `${formatEnergy(droppedRounded, 'kcal')} from an earlier week could not be carried again and was dropped.`
      : null;

  await db
    .insert(planWeek)
    .values({ userId, weekStart: addDays(weekStart, 7), carryInKcal: carried, carryNote, carryOff: false })
    .onConflictDoUpdate({
      target: [planWeek.userId, planWeek.weekStart],
      set: { carryInKcal: carried, carryNote, carryOff: false },
    });
  return { carried, dropped: droppedRounded };
}

/** What was carried into a week: `on` is false when nothing was, or the owner undid it. */
export async function carryInto(db: Db, userId: string, weekStart: Day): Promise<{ kcal: number; on: boolean }> {
  checkWeekStart(weekStart);
  const [row] = await db
    .select({ kcal: planWeek.carryInKcal, off: planWeek.carryOff })
    .from(planWeek)
    .where(and(eq(planWeek.userId, userId), eq(planWeek.weekStart, weekStart)));
  const kcal = row?.kcal ?? 0;
  return { kcal, on: kcal > 0 && !row.off };
}

/**
 * Undoes the carry into a week (`on` false) or puts it back (`on` true), keeping the figure
 * either way. Only this week or a later one: a closed week's figures stay as they ended.
 * Returns the carried figure.
 */
export async function setCarryOn(db: Db, userId: string, weekStart: Day, on: boolean, now: Date): Promise<number> {
  checkWeekStart(weekStart);
  if (weekStart < weekStartOf(logDayFor(now))) {
    throw new ValidationError({ weekStart: 'That week has closed, so its carry cannot change.' });
  }
  const [row] = await db
    .update(planWeek)
    .set({ carryOff: !on })
    .where(and(eq(planWeek.userId, userId), eq(planWeek.weekStart, weekStart), gt(planWeek.carryInKcal, 0)))
    .returning({ kcal: planWeek.carryInKcal });
  if (!row) throw new ValidationError({ weekStart: 'Nothing was carried into that week.' });
  return row.kcal;
}
