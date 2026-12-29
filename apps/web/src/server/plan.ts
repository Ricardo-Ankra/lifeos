import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { eater, foodLog, planItem, planItemEater, recipe } from '@/db/schema';
import { addDays, logDayFor, weekDays, weekStartOf, type Day } from '@/domain/dates';
import type { Slot } from '@/domain/forecast';
import { totalFibre } from '@/domain/fibre';
import { addUp, times, ZERO, type Nutrition } from '@/domain/nutrition';
import { SLOTS, type PlanStatus } from '@/domain/plan';
import { ensureOwnerEater, type EaterView } from './eaters';
import { NotFoundError, ValidationError } from './errors';
import { recipeNutrition } from './recipes';
import { checkDay, checkId, checkWeekStart } from './schemas';

export type { PlanStatus } from '@/domain/plan';

export type PlanItemView = {
  id: string;
  day: Day;
  slot: Slot;
  recipeId: string;
  recipeName: string;
  hasEstimate: boolean;
  eaters: EaterView[];
  ownerEats: boolean;
  portionsTotal: number;
  owner: Nutrition | null;
  status: PlanStatus;
  logId: string | null;
};

export type DayPlan = { day: Day; items: PlanItemView[]; alsoLogged: Nutrition | null; total: Nutrition | null };

const WINDOW_DAYS = 56;
const WINDOW_MESSAGE = 'You can plan up to 8 weeks back or ahead.';
const UNDO_MESSAGE = 'Undo the confirm first.';
const EATERS_MESSAGE = 'Choose at least one person.';

type ItemRow = typeof planItem.$inferSelect;
type LogRow = typeof foodLog.$inferSelect;

/** The Monday must be a real Monday within 8 weeks of this week. */
export function checkPlanWeek(weekStart: Day, now: Date): Day {
  const day = checkDay(weekStart, 'weekStart');
  if (weekStartOf(day) !== day) throw new ValidationError({ weekStart: WINDOW_MESSAGE });
  const thisWeek = weekStartOf(logDayFor(now));
  if (day < addDays(thisWeek, -WINDOW_DAYS) || day > addDays(thisWeek, WINDOW_DAYS)) {
    throw new ValidationError({ weekStart: WINDOW_MESSAGE });
  }
  return day;
}

function checkPlanDay(day: unknown, now: Date): Day {
  const d = checkDay(day, 'days');
  try {
    checkPlanWeek(weekStartOf(d), now);
  } catch {
    throw new ValidationError({ days: WINDOW_MESSAGE });
  }
  return d;
}

const logNutrition = (l: LogRow): Nutrition => ({
  kcal: l.kcal,
  proteinG: l.proteinG ?? 0,
  carbsG: l.carbsG ?? 0,
  fatG: l.fatG ?? 0,
  ...totalFibre(l),
});

const slotRank = (s: Slot): number => SLOTS.indexOf(s);

async function ownedItem(db: Db, userId: string, id: string): Promise<ItemRow> {
  checkId(id, 'Meal');
  const [row] = await db
    .select()
    .from(planItem)
    .where(and(eq(planItem.id, id), eq(planItem.userId, userId)));
  if (!row) throw new NotFoundError('Meal');
  return row;
}

async function checkEaterIds(db: Db, userId: string, eaterIds: string[]): Promise<string[]> {
  const ids = [...new Set(Array.isArray(eaterIds) ? eaterIds : [])];
  if (ids.length === 0) throw new ValidationError({ eaterIds: EATERS_MESSAGE });
  for (const id of ids) checkId(id, 'Person');
  const owned = await db
    .select({ id: eater.id })
    .from(eater)
    .where(and(eq(eater.userId, userId), inArray(eater.id, ids)));
  if (owned.length !== ids.length) throw new NotFoundError('Person');
  return ids;
}

async function linkedLogs(db: Db, userId: string, itemIds: string[]): Promise<Map<string, LogRow>> {
  const out = new Map<string, LogRow>();
  if (itemIds.length === 0) return out;
  const rows = await db
    .select()
    .from(foodLog)
    .where(and(eq(foodLog.userId, userId), inArray(foodLog.planItemId, itemIds)));
  for (const r of rows) if (r.planItemId) out.set(r.planItemId, r);
  return out;
}

async function eatersByItem(db: Db, itemIds: string[]): Promise<Map<string, EaterView[]>> {
  const out = new Map<string, EaterView[]>();
  if (itemIds.length === 0) return out;
  const rows = await db
    .select({ planItemId: planItemEater.planItemId, e: eater })
    .from(planItemEater)
    .innerJoin(eater, eq(eater.id, planItemEater.eaterId))
    .where(inArray(planItemEater.planItemId, itemIds))
    .orderBy(asc(eater.position), asc(eater.createdAt));
  for (const r of rows) {
    const list = out.get(r.planItemId) ?? [];
    list.push({ id: r.e.id, name: r.e.name, factor: r.e.portionFactor, isOwner: r.e.isOwner });
    out.set(r.planItemId, list);
  }
  return out;
}

async function itemsInRange(db: Db, userId: string, from: Day, to: Day): Promise<ItemRow[]> {
  const rows = await db
    .select()
    .from(planItem)
    .where(and(eq(planItem.userId, userId), gte(planItem.day, from), lte(planItem.day, to)))
    .orderBy(asc(planItem.day), asc(planItem.position), asc(planItem.createdAt));
  return rows.sort(
    (a, b) => a.day.localeCompare(b.day) || slotRank(a.slot) - slotRank(b.slot) || a.position - b.position,
  );
}

export async function loadWeekPlan(db: Db, userId: string, weekStart: Day, now: Date): Promise<DayPlan[]> {
  checkPlanWeek(weekStart, now);
  const days = weekDays(weekStart);
  const owner = await ensureOwnerEater(db, userId);
  const rows = await itemsInRange(db, userId, days[0], days[6]);
  const ids = rows.map((r) => r.id);
  const [eaters, logs, nutrition, dayLogs] = await Promise.all([
    eatersByItem(db, ids),
    linkedLogs(db, userId, ids),
    recipeNutrition(
      db,
      userId,
      rows.map((r) => r.recipeId),
    ),
    db
      .select()
      .from(foodLog)
      .where(and(eq(foodLog.userId, userId), gte(foodLog.day, days[0]), lte(foodLog.day, days[6]))),
  ]);

  const views: PlanItemView[] = rows.map((r) => {
    const info = nutrition.get(r.recipeId);
    const who = eaters.get(r.id) ?? [];
    const ownerEats = who.some((e) => e.isOwner);
    const log = logs.get(r.id) ?? null;
    const perPortion = info?.perPortion ?? ZERO;
    const ownerNutrition = log ? logNutrition(log) : ownerEats ? times(perPortion, owner.factor) : null;
    return {
      id: r.id,
      day: r.day,
      slot: r.slot,
      recipeId: r.recipeId,
      recipeName: info?.name ?? '',
      hasEstimate: info?.hasEstimate ?? false,
      eaters: who,
      ownerEats,
      portionsTotal: Math.round(who.reduce((sum, e) => sum + e.factor, 0) * 10) / 10,
      owner: ownerNutrition,
      status: log ? 'confirmed' : r.skipped ? 'skipped' : 'planned',
      logId: log?.id ?? null,
    };
  });

  return days.map((day) => {
    const items = views.filter((v) => v.day === day);
    const listed = new Set(items.map((i) => i.id));
    const logsToday = dayLogs.filter((l) => l.day === day);
    const off = logsToday.filter((l) => !(l.planItemId && listed.has(l.planItemId)));
    const planned = items.filter((i) => i.status === 'planned' && i.owner !== null).map((i) => i.owner as Nutrition);
    const hasAny = logsToday.length > 0 || planned.length > 0;
    return {
      day,
      items,
      alsoLogged: off.length > 0 ? addUp(off.map(logNutrition)) : null,
      total: hasAny ? addUp([...logsToday.map(logNutrition), ...planned]) : null,
    };
  });
}

export async function addPlanItems(
  db: Db,
  userId: string,
  input: { recipeId: string; slot: Slot; days: Day[]; eaterIds: string[] },
  now: Date,
): Promise<string[]> {
  checkId(input.recipeId, 'Recipe');
  const [owned] = await db
    .select({ id: recipe.id })
    .from(recipe)
    .where(and(eq(recipe.id, input.recipeId), eq(recipe.userId, userId)));
  if (!owned) throw new NotFoundError('Recipe');
  if (!SLOTS.includes(input.slot)) throw new ValidationError({ slot: 'Choose a meal time.' });
  if (!Array.isArray(input.days) || input.days.length === 0 || input.days.length > 7) {
    throw new ValidationError({ days: 'Choose from 1 to 7 days.' });
  }
  const days = [...new Set(input.days.map((d) => checkPlanDay(d, now)))];
  const eaterIds = await checkEaterIds(db, userId, input.eaterIds);
  return db.transaction(async (tx) => {
    const created: string[] = [];
    for (const day of days) {
      const [{ top }] = await tx
        .select({ top: sql<number>`coalesce(max(${planItem.position}), -1)::int` })
        .from(planItem)
        .where(and(eq(planItem.userId, userId), eq(planItem.day, day), eq(planItem.slot, input.slot)));
      const [row] = await tx
        .insert(planItem)
        .values({ userId, day, slot: input.slot, recipeId: input.recipeId, position: top + 1 })
        .returning({ id: planItem.id });
      await tx.insert(planItemEater).values(eaterIds.map((eaterId) => ({ planItemId: row.id, eaterId })));
      created.push(row.id);
    }
    return created;
  });
}

export async function setPlanItemEaters(
  db: Db,
  userId: string,
  id: string,
  eaterIds: string[],
  now: Date,
): Promise<void> {
  const item = await ownedItem(db, userId, id);
  checkPlanWeek(weekStartOf(item.day), now);
  const ids = await checkEaterIds(db, userId, eaterIds);
  const confirmed = (await linkedLogs(db, userId, [item.id])).has(item.id);
  if (confirmed) {
    const owner = await ensureOwnerEater(db, userId);
    if (!ids.includes(owner.id)) throw new ValidationError({ form: UNDO_MESSAGE });
  }
  await db.transaction(async (tx) => {
    await tx.delete(planItemEater).where(eq(planItemEater.planItemId, item.id));
    await tx.insert(planItemEater).values(ids.map((eaterId) => ({ planItemId: item.id, eaterId })));
    await tx
      .update(planItem)
      .set({ updatedAt: new Date() })
      .where(and(eq(planItem.id, item.id), eq(planItem.userId, userId)));
  });
}

export async function removePlanItem(db: Db, userId: string, id: string): Promise<void> {
  const item = await ownedItem(db, userId, id);
  if ((await linkedLogs(db, userId, [item.id])).has(item.id)) throw new ValidationError({ form: UNDO_MESSAGE });
  await db.delete(planItem).where(and(eq(planItem.id, item.id), eq(planItem.userId, userId)));
}

export async function copyLastWeek(db: Db, userId: string, weekStart: Day, now: Date): Promise<number> {
  checkPlanWeek(weekStart, now);
  const target = weekDays(weekStart);
  if ((await itemsInRange(db, userId, target[0], target[6])).length > 0) {
    throw new ValidationError({ form: 'This week already has meals planned.' });
  }
  const from = addDays(weekStart, -7);
  const source = await itemsInRange(db, userId, from, addDays(from, 6));
  if (source.length === 0) return 0;
  const eaters = await eatersByItem(
    db,
    source.map((s) => s.id),
  );
  return db.transaction(async (tx) => {
    let count = 0;
    for (const s of source) {
      const who = eaters.get(s.id) ?? [];
      if (who.length === 0) continue;
      const [row] = await tx
        .insert(planItem)
        .values({
          userId,
          day: addDays(s.day, 7),
          slot: s.slot,
          recipeId: s.recipeId,
          position: s.position,
          skipped: false,
        })
        .returning({ id: planItem.id });
      await tx.insert(planItemEater).values(who.map((e) => ({ planItemId: row.id, eaterId: e.id })));
      count += 1;
    }
    return count;
  });
}

export async function countPlanItemsForRecipe(db: Db, userId: string, recipeId: string): Promise<number> {
  checkId(recipeId, 'Recipe');
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(planItem)
    .where(and(eq(planItem.userId, userId), eq(planItem.recipeId, recipeId)));
  return n;
}

/** How many meals are planned in a week. Any Monday, inside the planning window or not. */
export async function countPlanItemsInWeek(db: Db, userId: string, weekStart: Day): Promise<number> {
  const start = checkWeekStart(weekStart);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(planItem)
    .where(and(eq(planItem.userId, userId), gte(planItem.day, start), lte(planItem.day, addDays(start, 6))));
  return n;
}

/** Plan items the owner eats that have no log entry yet, with kcal at the owner's current portion. */
export async function ownerPlannedForForecast(
  db: Db,
  userId: string,
  weekStart: Day,
): Promise<{ day: Day; slot: Slot; kcal: number; nutrition: Nutrition; skipped: boolean }[]> {
  const days = weekDays(weekStart);
  const owner = await ensureOwnerEater(db, userId);
  const rows = await itemsInRange(db, userId, days[0], days[6]);
  const ids = rows.map((r) => r.id);
  const [mine, logs, nutrition] = await Promise.all([
    ids.length === 0
      ? []
      : db
          .select({ id: planItemEater.planItemId })
          .from(planItemEater)
          .where(and(inArray(planItemEater.planItemId, ids), eq(planItemEater.eaterId, owner.id))),
    linkedLogs(db, userId, ids),
    recipeNutrition(
      db,
      userId,
      rows.map((r) => r.recipeId),
    ),
  ]);
  const ownerItems = new Set(mine.map((m) => m.id));
  return rows
    .filter((r) => ownerItems.has(r.id) && !logs.has(r.id))
    .map((r) => {
      const eaten = times(nutrition.get(r.recipeId)?.perPortion ?? ZERO, owner.factor);
      return { day: r.day, slot: r.slot, kcal: eaten.kcal, nutrition: eaten, skipped: r.skipped };
    });
}
