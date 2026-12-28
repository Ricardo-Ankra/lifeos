import type { DishBasis, DishType } from '../db/schema';
import { localDay, localMinutes, logDayFor, type Day } from './dates';
import { formatEnergy, formatEnergyNumber, roundedEnergy, type EnergyUnit } from './energy';
import { SLOT_TIMES, type Slot } from './forecast';
import type { GoalKind } from './goal';
import type { Nutrition } from './nutrition';
import { joinSlots, type PlanStatus } from './plan';

export type DishView = {
  id: string;
  name: string;
  comesWith: string | null;
  type: DishType;
  figure: Nutrition;
  basis: DishBasis;
  rejectedKcal: number | null;
  sourceUrl: string | null;
  hidden: boolean;
  addedByOwner: boolean;
};
/** `id: null` is a restaurant that is not saved yet. `menuDay: null` means no menu was found. */
export type RestaurantView = { id: string | null; name: string; menuDay: Day | null; dishes: DishView[] };
export type CheckedDish = { name: string; comesWith: string | null; type: DishType; figure: Nutrition };
export type CheckRow = { dishId: string | null; dish: CheckedDish; lighter: { change: string; saves: Nutrition } | null };
/** Meals the owner eats today. `kcal` is the owner's own portion. */
export type PlannedMeal = { id: string; slot: Slot; name: string; kcal: number; status: PlanStatus };
export type EatOutDay = {
  kind: GoalKind;
  day: Day;
  /** The goal intake, which may sit below the minimum. */
  dailyTargetKcal: number;
  /** The minimum intake: food up to it never sets the week back. */
  minimumKcal: number;
  loggedKcal: number;
  planned: PlannedMeal[];
  startMeal: Slot;
  mainsAhead: Slot[];
};
/**
 * What a dish does to today. `kcal` is what is left, or how far past the goal the day goes
 * (the dish itself for `more-over`). `weekKcal` is the part past the higher of the goal intake
 * and the minimum, which is all the week counts.
 */
export type DishEffect =
  | { kind: 'left'; kcal: number }
  | { kind: 'within-minimum'; kcal: number }
  | { kind: 'over' | 'more-over'; kcal: number; weekKcal: number };
export type MealRoom = { kcal: number; laterMeals: Slot[] };

const MAIN_MEALS: readonly Slot[] = ['breakfast', 'lunch', 'dinner'];
/** The share of the daily target a main meal that is still to come is given. */
const LATER_SHARE: Partial<Record<Slot, number>> = { lunch: 0.3, dinner: 0.35 };
const BREAKFAST_ENDS = 10 * 60 + 30;
const LUNCH_ENDS = 16 * 60;
const PICK_COUNT = 3;

/** The meal the owner is most likely about to eat. After midnight it is still dinner. */
export function startMeal(now: Date): Slot {
  if (localDay(now) !== logDayFor(now)) return 'dinner';
  const minutes = localMinutes(now);
  if (minutes < BREAKFAST_ENDS) return 'breakfast';
  if (minutes < LUNCH_ENDS) return 'lunch';
  return 'dinner';
}

/** Main meals whose time has not passed. None once the calendar day is past the log day. */
export function mainsAhead(now: Date): Slot[] {
  if (localDay(now) !== logDayFor(now)) return [];
  const minutes = localMinutes(now);
  return MAIN_MEALS.filter((slot) => {
    const time = SLOT_TIMES[slot];
    return time !== null && minutes < time;
  });
}

export function replaceable(day: EatOutDay, meal: Slot): PlannedMeal[] {
  return day.planned.filter((p) => p.slot === meal && p.status === 'planned');
}

/** What is left of the target after what is logged and what is still planned, ignoring meals being replaced. */
export function leftToday(day: EatOutDay, replacing: string[]): number {
  const planned = day.planned
    .filter((p) => p.status === 'planned' && !replacing.includes(p.id))
    .reduce((sum, p) => sum + p.kcal, 0);
  return day.dailyTargetKcal - day.loggedKcal - planned;
}

/** Room for `meal` once later meals that are not yet decided are held back. */
export function mealRoom(day: EatOutDay, meal: Slot, replacing: string[]): MealRoom {
  const later: Slot[] =
    meal === 'snack'
      ? day.mainsAhead.filter((s) => s === 'lunch' || s === 'dinner')
      : MAIN_MEALS.slice(MAIN_MEALS.indexOf(meal) + 1);
  let kcal = leftToday(day, replacing);
  const laterMeals: Slot[] = [];
  for (const slot of later) {
    const inSlot = day.planned.filter((p) => p.slot === slot && !replacing.includes(p.id));
    if (inSlot.some((p) => p.status === 'planned')) {
      laterMeals.push(slot); // already counted in leftToday, at its own figure
    } else if (!inSlot.some((p) => p.status === 'confirmed')) {
      kcal -= (LATER_SHARE[slot] ?? 0) * day.dailyTargetKcal;
      laterMeals.push(slot);
    }
  }
  return { kcal, laterMeals };
}

const proteinPerKcal = (d: DishView) => d.figure.proteinG / d.figure.kcal;

/** Up to three dishes to order: best protein per kcal among those that fit, then the lightest. */
export function pickDishes(dishes: DishView[], roomKcal: number): { picks: DishView[]; noneFit: boolean } {
  const candidates = dishes.filter((d) => !d.hidden && (d.type === 'main' || d.type === 'light'));
  const fits = candidates
    .filter((d) => d.figure.kcal <= roomKcal)
    .sort((a, b) => proteinPerKcal(b) - proteinPerKcal(a) || a.figure.kcal - b.figure.kcal)
    .slice(0, PICK_COUNT);
  const picks = [...fits];
  if (picks.length < PICK_COUNT) {
    const rest = candidates.filter((d) => !fits.includes(d)).sort((a, b) => a.figure.kcal - b.figure.kcal);
    picks.push(...rest.slice(0, PICK_COUNT - picks.length));
  }
  return { picks, noneFit: candidates.length > 0 && fits.length === 0 };
}

/** How far the minimum sits above the goal intake, or 0 when it does not. */
export function minimumGap(day: EatOutDay): number {
  return Math.max(0, day.minimumKcal - day.dailyTargetKcal);
}

/**
 * `leftKcal` is the room against the goal intake and `minimumGapKcal` is `minimumGap`. Past the
 * goal but within the minimum, the week does not move, since a day counts at least at the minimum.
 */
export function dishEffect(leftKcal: number, dishKcal: number, minimumGapKcal: number): DishEffect {
  const dish = Math.round(dishKcal);
  const after = Math.round(leftKcal) - dish;
  if (after >= 0) return { kind: 'left', kcal: after };
  const afterMinimum = Math.round(leftKcal + minimumGapKcal) - dish;
  if (afterMinimum >= 0) return { kind: 'within-minimum', kcal: -after };
  // A day already past the minimum before the dish counts the whole dish against the week.
  const weekKcal = Math.min(dish, -afterMinimum);
  if (leftKcal >= 0) return { kind: 'over', kcal: -after, weekKcal };
  return { kind: 'more-over', kcal: dish, weekKcal };
}

/** Only a fat-loss week has to make up for a day, so only there does a dish set the week back. */
export function effectText(effect: DishEffect, unit: EnergyUnit, kind: GoalKind): string {
  const n = formatEnergyNumber(effect.kcal, unit);
  if (effect.kind === 'left') return `${n} left today after this`;
  if (effect.kind === 'within-minimum') return `${n} over today’s goal, still within your minimum`;
  if (kind !== 'fat_loss') return `${effect.kind === 'over' ? '' : 'Another '}${n} over today’s target`;
  const week = formatEnergyNumber(effect.weekKcal, unit);
  if (effect.kind === 'over') return `${n} over today, which sets the week back by ${week}`;
  return `Another ${n} over today, which sets the week back by ${week}`;
}

/** The muted line under the room when the goal intake is below the minimum. */
export function minimumText(day: EatOutDay, unit: EnergyUnit): string | null {
  if (day.dailyTargetKcal >= day.minimumKcal) return null;
  return `Your minimum is ${formatEnergy(day.minimumKcal, unit, 10)}.`;
}

export function roomText(room: MealRoom, meal: Slot, unit: EnergyUnit): string | null {
  // A room that rounds to nothing is no room, so "About 0 kcal" is never shown.
  if (roundedEnergy(room.kcal, unit, 10) <= 0) return null;
  const name = meal === 'snack' ? 'a snack' : meal;
  const base = `About ${formatEnergy(room.kcal, unit, 10)} for ${name}`;
  return room.laterMeals.length > 0 ? `${base}, leaving room for ${joinSlots(room.laterMeals)}` : base;
}
