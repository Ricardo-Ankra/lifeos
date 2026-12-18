import type { Db } from '@/db/client';
import { logDayFor, weekStartOf } from '@/domain/dates';
import { mainsAhead, startMeal, type EatOutDay, type PlannedMeal } from '@/domain/eating-out';
import { listFood } from '../food-log';
import { loadWeekPlan } from '../plan';

/**
 * What the Eating out page needs to know about the current log day: food logged, and the
 * planned meals the owner eats, each at the owner's own portion as Today counts it.
 * `dailyTargetKcal` is the goal intake and `minimumKcal` the minimum, both from the week's forecast.
 */
export async function loadEatOutDay(
  db: Db,
  userId: string,
  dailyTargetKcal: number,
  minimumKcal: number,
  now: Date,
): Promise<EatOutDay> {
  const day = logDayFor(now);
  const [food, week] = await Promise.all([
    listFood(db, userId, day),
    loadWeekPlan(db, userId, weekStartOf(day), now),
  ]);
  const planned: PlannedMeal[] = (week.find((d) => d.day === day)?.items ?? [])
    .filter((i) => i.ownerEats)
    .map((i) => ({ id: i.id, slot: i.slot, name: i.recipeName, kcal: i.owner?.kcal ?? 0, status: i.status }));
  return {
    day,
    dailyTargetKcal,
    minimumKcal,
    loggedKcal: food.reduce((sum, f) => sum + f.kcal, 0),
    planned,
    startMeal: startMeal(now),
    mainsAhead: mainsAhead(now),
  };
}
