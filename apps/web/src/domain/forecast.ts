import type { MealSlot } from '../db/schema';
import { elapsedFraction, localDay, localMinutes, logDayFor, weekDays, type Day } from './dates';
import { netExerciseKcal } from './energy';
import { dailyTargetIntake } from './targets';

export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

// Compile-time check that Slot and the database enum cannot drift apart.
export type SlotMatchesMealSlot = MealSlot extends Slot ? (Slot extends MealSlot ? true : never) : never;
export const slotMatchesMealSlot: SlotMatchesMealSlot = true;
export const SLOT_TIMES: Record<Slot, number | null> = {
  breakfast: 9 * 60,
  lunch: 14 * 60,
  dinner: 20 * 60,
  snack: null, // counts only once the day is over
};

export type DayInput = {
  day: Day;
  food: { kcal: number }[];
  planned: { kcal: number; slot: Slot; skipped: boolean }[];
  exercise: { kcal: number; hours: number }[];
};

export type WeekInput = {
  weekStart: Day;
  now: Date;
  baselineKcal: number;
  floorKcal: number;
  goalDeficitKcal: number;
  carryInKcal: number;
  days: DayInput[];
};

export type DayFlag = 'unconfirmed' | 'neutral';
export type DayResult = {
  day: Day;
  status: 'past' | 'today' | 'future';
  intake: number;
  /** Burn so far: today counts its baseline only for the part of the day gone. */
  burn: number;
  /** The whole day's burn: baseline plus net exercise. */
  fullBurn: number;
  deficit: number;
  flags: DayFlag[];
};

export type WeekForecast = {
  targetDeficit: number;
  dailyTarget: { intake: number; floorBinds: boolean };
  soFar: number;
  pace: number;
  gap: number;
  elapsedDays: number;
  remainingDays: number;
  perDayNeeded: number | null;
  intakeNeeded: number | null;
  recommendedIntake: number | null;
  floorBinds: boolean;
  shortfall: number;
  projected: number;
  days: DayResult[];
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function computeWeekForecast(input: WeekInput): WeekForecast {
  const { weekStart, now, baselineKcal, floorKcal, goalDeficitKcal, carryInKcal, days } = input;
  const expected = weekDays(weekStart);
  if (days.length !== 7 || days.some((d, i) => d.day !== expected[i])) {
    throw new Error('days must be the 7 days of the week, in order');
  }

  const targetDeficit = goalDeficitKcal + carryInKcal;
  const dailyTarget = dailyTargetIntake(baselineKcal, targetDeficit, floorKcal);
  const today = logDayFor(now);
  const calendarDayOver = localDay(now) !== today; // the 00:00 to 04:00 window
  const nowMinutes = localMinutes(now);

  const netExercise = (d: DayInput) => sum(d.exercise.map((a) => netExerciseKcal(a, baselineKcal)));
  const foodKcal = (d: DayInput) => sum(d.food.map((f) => f.kcal));
  const livePlanned = (d: DayInput) => d.planned.filter((p) => !p.skipped);
  const plannedKcal = (d: DayInput) => sum(livePlanned(d).map((p) => p.kcal));
  const todayPlannedKcal = (d: DayInput) =>
    sum(
      livePlanned(d)
        .filter((p) => {
          if (calendarDayOver) return true;
          const t = SLOT_TIMES[p.slot];
          return t !== null && t <= nowMinutes;
        })
        .map((p) => p.kcal),
    );

  let elapsedDays = 0;
  let soFar = 0;
  let projected = 0;

  const results: DayResult[] = days.map((d) => {
    const status: DayResult['status'] = d.day < today ? 'past' : d.day === today ? 'today' : 'future';
    const flags: DayFlag[] = [];
    const fullBurn = baselineKcal + netExercise(d);
    const hasAnything = d.food.length > 0 || livePlanned(d).length > 0;
    let intake: number;
    let burn: number;
    let fullDayIntake: number;

    if (status === 'past') {
      elapsedDays += 1;
      if (livePlanned(d).length > 0) flags.push('unconfirmed');
      if (!hasAnything) {
        intake = dailyTarget.intake;
        flags.push('neutral');
      } else {
        intake = foodKcal(d) + plannedKcal(d);
      }
      burn = fullBurn;
      fullDayIntake = intake;
    } else if (status === 'today') {
      const fraction = elapsedFraction(now, d.day);
      elapsedDays += fraction;
      intake = foodKcal(d) + todayPlannedKcal(d);
      burn = baselineKcal * fraction + netExercise(d);
      fullDayIntake = hasAnything ? foodKcal(d) + plannedKcal(d) : dailyTarget.intake;
    } else {
      intake = hasAnything ? foodKcal(d) + plannedKcal(d) : dailyTarget.intake;
      burn = fullBurn;
      fullDayIntake = intake;
    }

    const deficit = burn - intake;
    if (status !== 'future') soFar += deficit;
    projected += fullBurn - fullDayIntake;
    return { day: d.day, status, intake, burn, fullBurn, deficit, flags };
  });

  const pace = (targetDeficit * elapsedDays) / 7;
  const gap = pace - soFar;
  const remainingDays = 7 - elapsedDays;

  let perDayNeeded: number | null = null;
  let intakeNeeded: number | null = null;
  let recommendedIntake: number | null = null;
  let floorBinds = false;
  let shortfall = 0;
  if (remainingDays >= 0.5) {
    perDayNeeded = (targetDeficit - soFar) / remainingDays;
    intakeNeeded = baselineKcal - perDayNeeded;
    recommendedIntake = Math.max(intakeNeeded, floorKcal);
    floorBinds = recommendedIntake > intakeNeeded;
    shortfall = floorBinds ? (recommendedIntake - intakeNeeded) * remainingDays : 0;
  }

  return {
    targetDeficit,
    dailyTarget,
    soFar,
    pace,
    gap,
    elapsedDays,
    remainingDays,
    perDayNeeded,
    intakeNeeded,
    recommendedIntake,
    floorBinds,
    shortfall,
    projected,
    days: results,
  };
}

/**
 * How a day stands against its share of the weekly deficit goal. The whole day's baseline
 * counts from the start, so the figure does not drift as the hours pass; exercise and food
 * move it. The floor does not lower the target: what food cannot reach, exercise can.
 */
export function todayDeficit(
  f: WeekForecast,
  dayIndex: number,
): { target: number; projected: number; toGo: number } {
  const d = f.days[dayIndex];
  const target = f.targetDeficit / 7;
  const projected = d.fullBurn - d.intake;
  return { target, projected, toGo: target - projected };
}

export function splitShortfall(
  shortfall: number,
  carryInKcal: number,
): { carryable: number; dropped: number } {
  return {
    carryable: Math.max(0, shortfall - carryInKcal),
    dropped: Math.min(shortfall, carryInKcal),
  };
}
