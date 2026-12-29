import { afterEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, planItem, planItemEater, restaurant, restaurantDish } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import type { CheckedDish, DishView } from '@/domain/eating-out';
import { addEater, listEaters } from '../eaters';
import { NotFoundError, ValidationError } from '../errors';
import { addPlanItems, loadWeekPlan } from '../plan';
import { confirmPlanItem, PLAN_CHANGED, skipPlanItem } from '../plan-log';
import { loadShoppingList } from '../shop/list';
import { addOtherUser, addTestRecipe, setup } from '../test-helpers';
import { DISH_GONE } from './dishes';
import { logDish, type LogDishInput } from './log-dish';
import { loadRestaurant, lookupMenu, touchRestaurant } from './menus';
import { createFakeRestaurantAi } from './restaurant-ai-fake';

// touchRestaurant is the last step of logDish; wrapped so one test can make it fail.
vi.mock('./menus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./menus')>();
  return { ...actual, touchRestaurant: vi.fn(actual.touchRestaurant) };
});

afterEach(closeTestDbs);

// Wednesday 16 Dec 2026, 12:00 in Johannesburg. The week starts Monday 14 Dec.
const LOOKED_UP = new Date('2026-12-14T10:00:00Z');
const NOW = new Date('2026-12-16T10:00:00Z');
const TODAY = '2026-12-16';
const WEEK = '2026-12-14';
const signal = () => new AbortController().signal;

const PRAWN_CURRY: CheckedDish = {
  name: 'Prawn curry',
  comesWith: 'rice',
  type: 'main',
  figure: { kcal: 812.34, proteinG: 40, carbsG: 70, fatG: 40, fibreG: null },
};
const KING_BURGER: CheckedDish = {
  name: 'King burger',
  comesWith: 'chips',
  type: 'main',
  figure: { kcal: 1150, proteinG: 48, carbsG: 100, fatG: 60, fibreG: null },
};
const SKIP_THE_CHIPS = { change: 'skip the chips', saves: { kcal: 380, proteinG: 4, carbsG: 48, fatG: 19, fibreG: null } };

async function steers(db: Db, userId: string): Promise<string> {
  const result = await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), LOOKED_UP);
  if (result.status !== 'ready') throw new Error(`expected ready, got ${result.status}`);
  return result.restaurantId;
}

async function world() {
  const { db, userId } = await setup();
  const [owner] = await listEaters(db, userId);
  const recipeId = await addTestRecipe(db, userId, 'Stew', 600);
  const plan = async (day: string, slot: 'lunch' | 'dinner' = 'lunch', eaterIds = [owner.id]) =>
    (await addPlanItems(db, userId, { recipeId, slot, days: [day], eaterIds }, NOW))[0];
  const restaurantId = await steers(db, userId);
  const dish = async (name: string): Promise<DishView> => {
    const found = (await loadRestaurant(db, userId, restaurantId)).dishes.find((d) => d.name === name);
    if (!found) throw new Error(`no dish named ${name}`);
    return found;
  };
  const logs = () => db.select().from(foodLog).where(eq(foodLog.userId, userId));
  const item = async (id: string, now = NOW) =>
    (await loadWeekPlan(db, userId, WEEK, now)).flatMap((d) => d.items).find((i) => i.id === id);
  const counts = async () => ({
    restaurants: (await db.select().from(restaurant)).length,
    dishes: (await db.select().from(restaurantDish)).length,
  });
  const lastUsed = async (id = restaurantId) =>
    (await db.select({ at: restaurant.lastUsedAt }).from(restaurant).where(eq(restaurant.id, id)))[0].at;
  return { db, userId, owner, plan, restaurantId, dish, logs, item, counts, lastUsed };
}

const input = (over: Partial<LogDishInput> & Pick<LogDishInput, 'where' | 'dish'>): LogDishInput => ({
  lighter: null,
  replacing: [],
  ...over,
});

const message = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (err) {
    if (err instanceof ValidationError) return Object.values(err.fields)[0];
    throw err;
  }
  throw new Error('expected a refusal');
};

describe('logDish', () => {
  it('logs a saved dish', async () => {
    const { db, userId, restaurantId, dish, logs, lastUsed } = await world();
    const chicken = await dish('Flame-grilled chicken');
    const { logId } = await logDish(db, userId, input({ where: { id: restaurantId }, dish: { dishId: chicken.id } }), NOW);
    const rows = await logs();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: logId,
      day: TODAY,
      loggedAt: NOW,
      source: 'cheat',
      name: 'Flame-grilled chicken',
      kcal: 520,
      proteinG: 48,
      carbsG: 20,
      fatG: 27,
      enteredUnit: 'kcal',
      enteredValue: 520,
      isEstimate: true,
      sourceNote: 'Steers. Figure from menucalories.co.za.',
      planItemId: null,
      recipeId: null,
    });
    expect(await lastUsed()).toEqual(NOW);
  });

  it('logs a typed dish and adds it to the menu', async () => {
    const { db, userId, restaurantId, logs, counts, lastUsed } = await world();
    const before = await counts();
    await logDish(db, userId, input({ where: { id: restaurantId }, dish: { checked: PRAWN_CURRY } }), NOW);
    const [row] = await logs();
    expect(row).toMatchObject({
      name: 'Prawn curry',
      kcal: 812.34,
      enteredValue: 812.3,
      source: 'cheat',
      isEstimate: true,
      sourceNote: 'Steers. Estimated.',
    });
    const saved = (await loadRestaurant(db, userId, restaurantId)).dishes.find((d) => d.name === 'Prawn curry');
    expect(saved).toMatchObject({ addedByOwner: true, basis: 'estimate', figure: PRAWN_CURRY.figure });
    expect(await counts()).toEqual({ restaurants: 1, dishes: before.dishes + 1 });
    expect(await lastUsed()).toEqual(NOW);
  });

  it('logs a typed dish at a typed restaurant and saves both', async () => {
    const { db, userId, logs } = await world();
    await logDish(db, userId, input({ where: { name: ' Moonlight Grill ' }, dish: { checked: PRAWN_CURRY } }), NOW);
    const [row] = await logs();
    expect(row.sourceNote).toBe('Moonlight Grill. Estimated.');
    const [saved] = await db
      .select()
      .from(restaurant)
      .where(and(eq(restaurant.userId, userId), eq(restaurant.name, 'Moonlight Grill')));
    expect(saved).toMatchObject({ menuReadAt: null, lastUsedAt: NOW });
    const dishes = (await loadRestaurant(db, userId, saved.id)).dishes.map((d) => d.name);
    expect(dishes).toEqual(['Prawn curry']);
  });

  it('logs a dish\u2019s fibre, one without as not known, and a lighter version\u2019s own', async () => {
    const { db, userId, restaurantId, logs } = await world();
    const curry = (name: string, fibreG: number | null) => ({
      checked: { ...PRAWN_CURRY, name, figure: { ...PRAWN_CURRY.figure, fibreG } },
    });
    const skip = { ...SKIP_THE_CHIPS, saves: { ...SKIP_THE_CHIPS.saves, fibreG: 4 } };
    const where = { id: restaurantId };
    await logDish(db, userId, input({ where, dish: curry('Known', 6) }), NOW);
    await logDish(db, userId, input({ where, dish: curry('Not known', null) }), NOW);
    await logDish(db, userId, input({ where, dish: curry('Less', 6), lighter: skip }), NOW);
    const fibre = new Map((await logs()).map((r) => [r.name, [r.fibreG, r.fibreUnknownKcal]]));
    expect(fibre).toEqual(new Map([['Known', [6, 0]], ['Not known', [null, 0]], ['Less, skip the chips', [2, 0]]]));
  });

  it('logs the lighter version and adds nothing', async () => {
    const { db, userId, restaurantId, logs, counts, lastUsed } = await world();
    const before = await counts();
    await logDish(
      db,
      userId,
      input({ where: { id: restaurantId }, dish: { checked: KING_BURGER }, lighter: SKIP_THE_CHIPS }),
      NOW,
    );
    await logDish(
      db,
      userId,
      input({ where: { name: 'Burger Palace' }, dish: { checked: KING_BURGER }, lighter: SKIP_THE_CHIPS }),
      NOW,
    );
    const rows = await logs();
    expect(rows.map((r) => r.sourceNote)).toEqual(['Steers. Estimated.', 'Burger Palace. Estimated.']);
    for (const row of rows) {
      expect(row).toMatchObject({
        name: 'King burger, skip the chips',
        kcal: 770,
        proteinG: 44,
        carbsG: 52,
        fatG: 41,
        enteredValue: 770,
        source: 'cheat',
        isEstimate: true,
      });
    }
    expect(await counts()).toEqual(before);
    expect(await lastUsed()).toEqual(LOOKED_UP);
  });

  it('logs the lighter version of a saved dish, noted as estimated', async () => {
    const { db, userId, restaurantId, dish, logs, counts, lastUsed } = await world();
    const before = await counts();
    const burger = await dish('King burger');
    await logDish(
      db,
      userId,
      input({ where: { id: restaurantId }, dish: { dishId: burger.id }, lighter: SKIP_THE_CHIPS }),
      NOW,
    );
    const [row] = await logs();
    expect(row).toMatchObject({ name: 'King burger, skip the chips', kcal: 770, sourceNote: 'Steers. Estimated.' });
    expect(await counts()).toEqual(before);
    expect(await lastUsed()).toEqual(NOW);
  });

  it('cuts a long lighter name to 200 characters', async () => {
    const { db, userId, restaurantId, logs } = await world();
    const name = 'B'.repeat(120);
    const change = 'c'.repeat(80);
    await logDish(
      db,
      userId,
      input({
        where: { id: restaurantId },
        dish: { checked: { ...KING_BURGER, name } },
        lighter: { change, saves: SKIP_THE_CHIPS.saves },
      }),
      NOW,
    );
    const [row] = await logs();
    expect(row.name).toBe(`${name}, ${change}`.slice(0, 200));
  });

  it('refuses a lighter version that saves too little, and logs nothing', async () => {
    const { db, userId, restaurantId, logs, counts, plan, item } = await world();
    const before = await counts();
    const meal = await plan(TODAY);
    const tiny = { change: 'no salt', saves: { kcal: 10, proteinG: 0, carbsG: 0, fatG: 0, fibreG: null } };
    expect(
      await message(
        logDish(
          db,
          userId,
          input({ where: { id: restaurantId }, dish: { checked: PRAWN_CURRY }, lighter: tiny, replacing: [meal] }),
          NOW,
        ),
      ),
    ).toBe(DISH_GONE);
    expect(await logs()).toHaveLength(0);
    expect(await counts()).toEqual(before);
    expect((await item(meal))?.status).toBe('planned');
  });

  it('replaces a meal eaten alone', async () => {
    const { db, userId, restaurantId, dish, logs, plan, item } = await world();
    const meal = await plan(TODAY);
    expect((await loadShoppingList(db, userId, WEEK, NOW)).hasMeals).toBe(true);
    const chicken = await dish('Flame-grilled chicken');
    await logDish(
      db,
      userId,
      input({ where: { id: restaurantId }, dish: { dishId: chicken.id }, replacing: [meal] }),
      NOW,
    );
    expect(await logs()).toHaveLength(1);
    expect(await item(meal)).toMatchObject({ status: 'skipped', ownerEats: true });
    expect((await loadShoppingList(db, userId, WEEK, NOW)).hasMeals).toBe(false);
  });

  it('replaces a shared meal for the owner only', async () => {
    const { db, userId, owner, restaurantId, dish, plan, item } = await world();
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    const meal = await plan(TODAY, 'lunch', [owner.id, kid.id]);
    const chicken = await dish('Flame-grilled chicken');
    await logDish(
      db,
      userId,
      input({ where: { id: restaurantId }, dish: { dishId: chicken.id }, replacing: [meal] }),
      NOW,
    );
    const after = await item(meal);
    expect(after).toMatchObject({ status: 'planned', ownerEats: false });
    expect(after?.eaters.map((e) => e.id)).toEqual([kid.id]);
    expect((await loadShoppingList(db, userId, WEEK, NOW)).hasMeals).toBe(true);
  });

  type World = Awaited<ReturnType<typeof world>>;
  it.each([
    ['confirmed', async (w: World, id: string) => void (await confirmPlanItem(w.db, w.userId, id, NOW))],
    ['skipped', async (w: World, id: string) => skipPlanItem(w.db, w.userId, id, NOW)],
    ['removed', async (w: World, id: string) => void (await w.db.delete(planItem).where(eq(planItem.id, id)))],
    [
      'no longer eaten by the owner',
      async (w: World, id: string) =>
        void (await w.db
          .delete(planItemEater)
          .where(and(eq(planItemEater.planItemId, id), eq(planItemEater.eaterId, w.owner.id)))),
    ],
  ])('a meal %s in the meantime stops everything', async (_, change) => {
    const w = await world();
    const { db, userId } = w;
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    const stale = await w.plan(TODAY, 'lunch', [w.owner.id, kid.id]);
    const other = await w.plan(TODAY, 'lunch');
    await change(w, stale);
    const logsBefore = (await w.logs()).length;
    const before = await w.counts();

    const typed = input({ where: { name: 'Moonlight Grill' }, dish: { checked: PRAWN_CURRY }, replacing: [other, stale] });
    expect(await message(logDish(db, userId, typed, NOW))).toBe(PLAN_CHANGED);
    const onMenu = input({ where: { id: w.restaurantId }, dish: { checked: PRAWN_CURRY }, replacing: [stale, other] });
    expect(await message(logDish(db, userId, onMenu, NOW))).toBe(PLAN_CHANGED);

    expect(await w.logs()).toHaveLength(logsBefore);
    expect(await w.counts()).toEqual(before);
    expect(await w.item(other)).toMatchObject({ status: 'planned', ownerEats: true });
    expect(await w.lastUsed()).toEqual(LOOKED_UP);
  });

  it('a failure after the meals are replaced rolls everything back', async () => {
    const { db, userId, owner, plan, item, logs, counts, lastUsed } = await world();
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    const alone = await plan(TODAY, 'lunch');
    const shared = await plan(TODAY, 'lunch', [owner.id, kid.id]);
    const before = await counts();
    vi.mocked(touchRestaurant).mockClear().mockRejectedValueOnce(new Error('touch failed'));
    const typed = input({ where: { name: 'Moonlight Grill' }, dish: { checked: PRAWN_CURRY }, replacing: [alone, shared] });
    await expect(logDish(db, userId, typed, NOW)).rejects.toThrow('touch failed');
    expect(vi.mocked(touchRestaurant)).toHaveBeenCalledTimes(1);

    expect(await item(alone)).toMatchObject({ status: 'planned', ownerEats: true });
    const sharedAfter = await item(shared);
    expect(sharedAfter).toMatchObject({ status: 'planned', ownerEats: true });
    expect(sharedAfter?.eaters.map((e) => e.id).sort()).toEqual([owner.id, kid.id].sort());
    expect(await logs()).toHaveLength(0);
    expect(await counts()).toEqual(before);
    expect(await lastUsed()).toEqual(LOOKED_UP);
  });

  it('a dish that has gone logs nothing', async () => {
    const { db, userId, restaurantId, dish, logs, plan, item, lastUsed } = await world();
    const meal = await plan(TODAY);
    const chicken = await dish('Flame-grilled chicken');
    await db.delete(restaurantDish).where(eq(restaurantDish.id, chicken.id));
    const gone = input({ where: { id: restaurantId }, dish: { dishId: chicken.id }, replacing: [meal] });
    expect(await message(logDish(db, userId, gone, NOW))).toBe(DISH_GONE);
    expect(await logs()).toHaveLength(0);
    expect((await item(meal))?.status).toBe('planned');
    expect(await lastUsed()).toEqual(LOOKED_UP);
  });

  it("yesterday's planned meal cannot be replaced", async () => {
    const { db, userId, restaurantId, dish, logs, plan, item } = await world();
    const meal = await plan('2026-12-15', 'dinner');
    const chicken = await dish('Flame-grilled chicken');
    const logIt = input({ where: { id: restaurantId }, dish: { dishId: chicken.id }, replacing: [meal] });
    const morning = new Date('2026-12-16T02:30:00Z'); // 04:30 in Johannesburg
    expect(await message(logDish(db, userId, logIt, morning))).toBe(PLAN_CHANGED);
    expect(await logs()).toHaveLength(0);
    const lateNight = new Date('2026-12-16T01:30:00Z'); // 03:30 in Johannesburg, still the 15th's log day
    await logDish(db, userId, logIt, lateNight);
    const [row] = await logs();
    expect(row.day).toBe('2026-12-15');
    expect((await item(meal))?.status).toBe('skipped');
  });

  it("another owner's dish and planned meal are refused", async () => {
    const { db, userId, restaurantId, dish, plan, item } = await world();
    const meal = await plan(TODAY);
    const chicken = await dish('Flame-grilled chicken');
    const other = await addOtherUser(db);
    const theirs = await steers(db, other);
    const count = async (id: string) => (await db.select().from(foodLog).where(eq(foodLog.userId, id))).length;

    await expect(
      logDish(db, other, input({ where: { id: restaurantId }, dish: { dishId: chicken.id } }), NOW),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await message(logDish(db, other, input({ where: { id: theirs }, dish: { dishId: chicken.id } }), NOW))).toBe(
      DISH_GONE,
    );
    const ownDish = (await loadRestaurant(db, other, theirs)).dishes[0];
    expect(
      await message(
        logDish(db, other, input({ where: { id: theirs }, dish: { dishId: ownDish.id }, replacing: [meal] }), NOW),
      ),
    ).toBe(PLAN_CHANGED);

    expect(await count(other)).toBe(0);
    expect(await count(userId)).toBe(0);
    expect(await item(meal)).toMatchObject({ status: 'planned', ownerEats: true });
  });

  it('refuses malformed input without writing', async () => {
    const { db, userId, restaurantId, logs } = await world();
    const bad = [
      { where: { id: restaurantId }, dish: null, lighter: null, replacing: [] },
      { where: { id: restaurantId }, dish: { checked: PRAWN_CURRY }, lighter: { change: '', saves: SKIP_THE_CHIPS.saves }, replacing: [] },
      { where: { id: restaurantId }, dish: { checked: PRAWN_CURRY }, lighter: null, replacing: 'all' },
    ] as unknown as LogDishInput[];
    for (const b of bad) {
      await expect(logDish(db, userId, b, NOW)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(await logs()).toHaveLength(0);
  });
});
