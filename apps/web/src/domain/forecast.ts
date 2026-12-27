import type { MealSlot } from '../db/schema';
import { elapsedFraction, localDay, localMinutes, logDayFor, weekDays, type Day } from './dates';
import { countPastDay, type DayRating } from './day-rating';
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

/** Whether today's planned meal in this slot counts as eaten yet. */
export function slotHasPassed(slot: Slot, now: Date): boolean {
  if (localDay(now) !== logDayFor(now)) return true; // the 00:00 to 04:00 window: the log day is over
  const t = SLOT_TIMES[slot];
  return t !== null && t <= localMinutes(now);
}

export type DayInput = {
  day: Day;
  food: { kcal: number }[];
  planned: { kcal: number; slot: Slot; skipped: boolean }[];
  exercise: { kcal: number; hours: number }[];
  /** The owner's rating of a day gone by. It counts for nothing on today or a day ahead. */
  rating?: DayRating | null;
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

/**
 * `unconfirmed`: a past day still has planned meals nobody confirmed, counted as eaten.
 * `assumed`: a past day has less than the minimum logged (nothing at all included) and the owner
 * has not rated it, so it is taken to have eaten what it burnt: no deficit.
 */
export type DayFlag = 'unconfirmed' | 'assumed';
export type DayResult = {
  day: Day;
  status: 'past' | 'today' | 'future';
  /**
   * Today: food plus planned meals whose slot time has passed (Eaten on Today).
   * Past and future days: the intake the day counts at in the week.
   */
  intake: number;
  /** Food logged plus every live planned meal, whatever its slot time. */
  committed: number;
  /** Burn so far: today counts its baseline only for the part of the day gone. */
  burn: number;
  /** The whole day's burn: baseline plus net exercise. */
  fullBurn: number;
  deficit: number;
  flags: DayFlag[];
  /** A past day's rating in force, the owner's or the automatic one; null for today and days ahead. */
  rating: DayRating | null;
  ratedByOwner: boolean;
};

export type WeekForecast = {
  targetDeficit: number;
  /** Capped at the minimum. Settings' macros and the To finish logic use it. */
  dailyTarget: { intake: number; floorBinds: boolean };
  baselineKcal: number;
  /** The minimum daily intake (the floor). */
  minimumKcal: number;
  /** What a day can eat and still meet its share of the target. Not capped: may be below the minimum. */
  goalIntake: number;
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
  /**
   * The whole days the To finish figures cover: today and the days ahead, or only the days
   * ahead once today has more than they allow. 0 when there are none.
   */
  daysToFinish: number;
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
  const goalIntake = baselineKcal - targetDeficit / 7;
  // The least today or a day ahead can count at: nobody plans to eat below their minimum.
  const countedAtLeast = Math.max(goalIntake, floorKcal);
  const today = logDayFor(now);

  const netExercise = (d: DayInput) => sum(d.exercise.map((a) => netExerciseKcal(a, baselineKcal)));
  const foodKcal = (d: DayInput) => sum(d.food.map((f) => f.kcal));
  const livePlanned = (d: DayInput) => d.planned.filter((p) => !p.skipped);
  const plannedKcal = (d: DayInput) => sum(livePlanned(d).map((p) => p.kcal));
  const todayPlannedKcal = (d: DayInput) =>
    sum(
      livePlanned(d)
        .filter((p) => slotHasPassed(p.slot, now))
        .map((p) => p.kcal),
    );

  let elapsedDays = 0;
  let soFar = 0;
  let projected = 0;

  const results: DayResult[] = days.map((d) => {
    const status: DayResult['status'] = d.day < today ? 'past' : d.day === today ? 'today' : 'future';
    const flags: DayFlag[] = [];
    const fullBurn = baselineKcal + netExercise(d);
    const committed = foodKcal(d) + plannedKcal(d);
    let intake: number;
    let burn: number;
    let fullDayIntake: number;
    let rating: DayRating | null = null;
    let ratedByOwner = false;

    if (status === 'past') {
      elapsedDays += 1;
      if (livePlanned(d).length > 0) flags.push('unconfirmed');
      const counted = countPastDay({ committed, burn: fullBurn, floorKcal, goalIntake, rating: d.rating ?? null });
      intake = counted.intake;
      rating = counted.rating;
      ratedByOwner = counted.byOwner;
      if (rating === 'normal' && !ratedByOwner) flags.push('assumed');
      burn = fullBurn;
      fullDayIntake = intake;
    } else if (status === 'today') {
      const fraction = elapsedFraction(now, d.day);
      elapsedDays += fraction;
      intake = foodKcal(d) + todayPlannedKcal(d);
      burn = baselineKcal * fraction + netExercise(d);
      // An unfinished day counts at least the goal intake, so logging food never improves the projection.
      fullDayIntake = Math.max(committed, countedAtLeast);
    } else {
      intake = Math.max(committed, countedAtLeast);
      burn = fullBurn;
      fullDayIntake = intake;
    }

    const deficit = burn - intake;
    if (status !== 'future') soFar += deficit;
    projected += fullBurn - fullDayIntake;
    return { day: d.day, status, intake, committed, burn, fullBurn, deficit, flags, rating, ratedByOwner };
  });

  const pace = (targetDeficit * elapsedDays) / 7;
  const gap = pace - soFar;
  const remainingDays = 7 - elapsedDays;

  let perDayNeeded: number | null = null;
  let intakeNeeded: number | null = null;
  let recommendedIntake: number | null = null;
  let floorBinds = false;
  let shortfall = 0;
  let daysToFinish = 0;

  // To finish counts today as a whole day, like the Today screen: its whole burn, and at least
  // what is logged or planned for it. Food logged under the day's share therefore moves
  // nothing, and the figures do not drift as the hours pass.
  const pastDeficit = sum(results.filter((r) => r.status === 'past').map((r) => r.deficit));
  const todayResult = results.find((r) => r.status === 'today');
  const future = results.filter((r) => r.status === 'future');
  const eatenToday = todayResult?.committed ?? 0;

  if (todayResult || future.length > 0) {
    // The most the week can still reach: today at no less than the minimum, days ahead at it.
    const best =
      pastDeficit +
      (todayResult ? todayResult.fullBurn - Math.max(eatenToday, floorKcal) : 0) +
      sum(future.map((r) => r.fullBurn - floorKcal));
    shortfall = Math.max(0, targetDeficit - best);
  }

  if (remainingDays >= 0.5) {
    const needed = targetDeficit - pastDeficit;
    // One intake for today and every day ahead that lands the week on its target.
    let days = todayResult ? [todayResult, ...future] : future;
    let toFind = needed;
    const evenIntake = (sum(days.map((r) => r.fullBurn)) - toFind) / days.length;
    // Today already has more than that (and more than the minimum): it counts at that, and the
    // days ahead carry the rest. On the last day there are none, so there is nothing to advise.
    if (todayResult && eatenToday > Math.max(evenIntake, floorKcal)) {
      toFind = needed - (todayResult.fullBurn - eatenToday);
      days = future;
    }

    if (days.length > 0) {
      daysToFinish = days.length;
      perDayNeeded = toFind / daysToFinish;
      intakeNeeded = sum(days.map((r) => r.fullBurn)) / daysToFinish - perDayNeeded;
      recommendedIntake = Math.max(intakeNeeded, floorKcal);
      floorBinds = recommendedIntake > intakeNeeded;
    }
  }

  return {
    targetDeficit,
    dailyTarget,
    baselineKcal,
    minimumKcal: floorKcal,
    goalIntake,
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
    daysToFinish,
    projected,
    days: results,
  };
}

export type DayOutlook = {
  /** T: the day's share of the weekly target deficit. */
  target: number;
  /** D: the whole day's projected deficit, counting at least the goal intake as eaten. */
  deficit: number;
  /** R: what is left to eat and stay on target. Negative once over. */
  room: number;
  /** I: the goal intake. */
  goalIntake: number;
  /** How far the minimum sits above the goal intake, or null when it does not. */
  guardGap: number | null;
  /** E: net exercise logged for the day. */
  exercise: number;
};

/**
 * How a day in progress stands against its share of the weekly deficit goal. The whole
 * day's baseline counts from the start, so the figures do not drift as the hours pass. Food
 * lowers the room and, once past the goal intake, the deficit; a workout adds to the deficit
 * and leaves the room alone. The minimum does not lower the target: what food cannot reach,
 * exercise can.
 */
export function dayOutlook(f: WeekForecast, dayIndex: number): DayOutlook {
  const d = f.days[dayIndex];
  const { goalIntake, minimumKcal } = f;
  return {
    target: f.targetDeficit / 7,
    deficit: d.fullBurn - Math.max(d.committed, goalIntake),
    room: goalIntake - d.committed,
    goalIntake,
    guardGap: goalIntake < minimumKcal ? minimumKcal - goalIntake : null,
    exercise: d.fullBurn - f.baselineKcal,
  };
}

/** What of a shortfall moves on: not what was itself carried in, and no more than the limit. */
export function splitShortfall(
  shortfall: number,
  carryInKcal: number,
  limitKcal: number,
): { carryable: number; dropped: number } {
  const carryable = Math.min(limitKcal, Math.max(0, shortfall - carryInKcal));
  return { carryable, dropped: shortfall - carryable };
}
