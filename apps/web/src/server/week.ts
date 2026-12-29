import { and, eq, gt, gte, lte } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, manualWorkout, planWeek } from '@/db/schema';
import { addDays, logDayFor, weekDays, weekStartOf, type Day } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { computeDayMacros, type DayMacros, type Macros } from '@/domain/macros';
import { computeWeekForecast, splitShortfall, type WeekForecast } from '@/domain/forecast';
import type { BalanceDay } from '@/domain/check-in';
import { goalInForce, lossKgPerWeek, type GoalVersion } from '@/domain/goal';
import type { WorkoutToCome } from '@/domain/planned-workouts';
import { carryLimit, defaultFibre, defaultMacros, weeklyTargetDeficit } from '@/domain/targets';
import { loadBody, type Missing } from './body';
import { listDayRatings } from './day-ratings';
import { ValidationError } from './errors';
import { listGoals } from './goals';
import { ownerPlannedForForecast } from './plan';
import { checkWeekStart } from './schemas';

export { NotFoundError, ValidationError } from './errors';

export type WeekResult =
  | { status: 'incomplete'; missing: Missing[] }
  | {
      status: 'ok';
      forecast: WeekForecast;
      /** The goal this week is judged by. */
      goal: GoalVersion;
      /** The weight the week's sums use: the latest up to its Sunday. */
      weightKg: number;
      bmrKcal: number;
      /** The macro targets of a day with no workout. */
      macros: Macros;
      /** Each day's own targets, Monday first: maintenance and gain add a workout's burn to carbs. */
      macroTargets: Macros[];
      /** Grams of fibre a day, the same every day: a workout does not raise it. */
      fibreTarget: number;
      /** Macros eaten and committed per day, Monday first. */
      macroDays: DayMacros[];
      energyUnit: EnergyUnit;
      carryNote: string | null;
      /** The carry counted this week; 0 when none, or when the owner undid it. */
      carryInKcal: number;
      /** A carry into this week the owner undid, which can be put back; else 0. */
      undoneCarryKcal: number;
      /** The most this week can carry into the next one. */
      carryLimitKcal: number;
    };

type Built = Extract<WeekResult, { status: 'ok' }>;

/**
 * `burnAdjustKcal` takes the place of the one on the week's goal. `extra` are workouts the
 * forecast counts as if logged; nothing else does.
 */
async function build(
  db: Db,
  userId: string,
  weekStart: Day,
  now: Date,
  burnAdjustKcal?: number,
  extra: WorkoutToCome[] = [],
): Promise<Built | { status: 'incomplete'; missing: Missing[] }> {
  const weekEnd = addDays(weekStart, 6);
  const body = await loadBody(db, userId, weekStart);
  if (body.status === 'incomplete') return body;
  const goals = await listGoals(db, userId);
  const goal = goalInForce(goals, weekStart);
  if (goal === null) return { status: 'incomplete', missing: ['goal'] };
  const { profile, weightKg, bmrKcal, floorKcal } = body;
  const baselineKcal = body.baselineKcal + (burnAdjustKcal ?? goal.burnAdjustKcal);

  const [plan] = await db
    .select()
    .from(planWeek)
    .where(and(eq(planWeek.userId, userId), eq(planWeek.weekStart, weekStart)));
  const storedCarry = plan?.carryInKcal ?? 0;
  const carryOff = plan?.carryOff ?? false;
  // Only a deficit can be carried. The row stays, for a change back to fat loss.
  const losing = goal.kind === 'fat_loss';
  const carryInKcal = carryOff || !losing ? 0 : storedCarry;

  const food = await db
    .select({
      day: foodLog.day,
      kcal: foodLog.kcal,
      proteinG: foodLog.proteinG,
      carbsG: foodLog.carbsG,
      fatG: foodLog.fatG,
      fibreG: foodLog.fibreG,
      fibreUnknownKcal: foodLog.fibreUnknownKcal,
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
    kind: goal.kind,
    weekStart,
    now,
    baselineKcal,
    floorKcal,
    goalDeficitKcal: weeklyTargetDeficit(lossKgPerWeek(goal, weightKg), 0),
    carryInKcal,
    days: weekDays(weekStart).map((day) => ({
      day,
      food: food.filter((f) => f.day === day).map((f) => ({ kcal: f.kcal })),
      planned: planned.filter((p) => p.day === day).map((p) => ({ kcal: p.kcal, slot: p.slot, skipped: p.skipped })),
      exercise: [...workouts, ...extra]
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

  const nextGoal = goalInForce(goals, addDays(weekStart, 7)) ?? goal;
  const defaults = defaultMacros(weightKg, forecast.dailyTarget.intake, goal.kind);
  const macros: Macros = {
    proteinG: profile.proteinG ?? defaults.proteinG,
    fatG: profile.fatG ?? defaults.fatG,
    carbsG: profile.carbsG ?? defaults.carbsG,
  };
  return {
    status: 'ok',
    forecast,
    goal,
    weightKg,
    bmrKcal,
    macroDays,
    macros,
    macroTargets: forecast.days.map((d) =>
      losing ? macros : { ...macros, carbsG: macros.carbsG + Math.round((d.goalIntake - forecast.dailyTarget.intake) / 4) },
    ),
    fibreTarget: profile.fibreG ?? defaultFibre(forecast.dailyTarget.intake),
    energyUnit: profile.energyUnit,
    // The note is about what this carry dropped, so it goes when the carry does.
    carryNote: carryOff || !losing ? null : (plan?.carryNote ?? null),
    carryInKcal,
    undoneCarryKcal: carryOff && losing ? storedCarry : 0,
    carryLimitKcal: carryLimit(weeklyTargetDeficit(lossKgPerWeek(nextGoal, weightKg), 0), baselineKcal),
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
    goal: built.goal,
    weightKg: built.weightKg,
    bmrKcal: built.bmrKcal,
    macros: built.macros,
    macroTargets: built.macroTargets,
    fibreTarget: built.fibreTarget,
    macroDays: built.macroDays,
    energyUnit: built.energyUnit,
    carryNote: built.carryNote,
    carryInKcal: built.carryInKcal,
    undoneCarryKcal: built.undoneCarryKcal,
    carryLimitKcal: built.carryLimitKcal,
  };
}

/** The week's forecast as if these workouts were already logged. Only the Week tab asks for it. */
export async function loadForecastWith(
  db: Db,
  userId: string,
  weekStart: Day,
  now: Date,
  extra: WorkoutToCome[],
): Promise<WeekForecast | null> {
  const built = await build(db, userId, checkWeekStart(weekStart), now, undefined, extra);
  return built.status === 'ok' ? built.forecast : null;
}

/**
 * The days from one to another, both included and all gone by, each week at its own weight but
 * every week at this burn adjustment.
 */
export async function loadBalanceDays(
  db: Db,
  userId: string,
  from: Day,
  to: Day,
  burnAdjustKcal: number,
  now: Date,
): Promise<BalanceDay[]> {
  const weekStarts: Day[] = [];
  for (let week = weekStartOf(from); week <= to; week = addDays(week, 7)) weekStarts.push(week);
  const weeks = await Promise.all(weekStarts.map((week) => build(db, userId, week, now, burnAdjustKcal)));
  const days: BalanceDay[] = [];
  for (const week of weeks) {
    if (week.status === 'incomplete') return [];
    for (const d of week.forecast.days) {
      if (d.day < from || d.day > to) continue;
      days.push({
        day: d.day,
        deficitKcal: d.deficit,
        fullLog: d.rating === 'as_logged',
        automatic: d.rating === 'normal' && !d.ratedByOwner,
      });
    }
  }
  return days;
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
    throw new ValidationError({ profile: 'Finish your profile and set a goal before carrying a shortfall.' });
  }
  const { carryable, dropped } = splitShortfall(built.forecast.shortfall, built.carryInKcal, built.carryLimitKcal);
  const carried = Math.round(carryable);
  const droppedRounded = Math.round(dropped);
  if (carried === 0 && droppedRounded === 0) return { carried: 0, dropped: 0 };
  const carryNote =
    droppedRounded > 0
      ? `${formatEnergy(droppedRounded, 'kcal')} could not be carried into this week and was dropped.`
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
