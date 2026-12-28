import type { Db } from '@/db/client';
import { logDayFor, weekStartOf } from '@/domain/dates';
import { mainsAhead, startMeal, type EatOutDay, type PlannedMeal } from '@/domain/eating-out';
import { listFood } from '../food-log';
import { loadWeekPlan } from '../plan';

/**
 * What the Eating out page needs to know about the current log day: food logged, and the
 * planned meals the owner eats, each at the owner's own portion as Today counts it.
 * `target` comes from the week's forecast: today's goal intake and the minimum.
 */
export async function loadEatOutDay(
  db: Db,
  userId: string,
  target: Pick<EatOutDay, 'kind' | 'dailyTargetKcal' | 'minimumKcal'>,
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
    ...target,
    loggedKcal: food.reduce((sum, f) => sum + f.kcal, 0),
    planned,
    startMeal: startMeal(now),
    mainsAhead: mainsAhead(now),
  };
}
