import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { foodLog, ingredient, planItem, planItemEater, recipe, recipeLine } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { eq } from 'drizzle-orm';
import { addEater, listEaters } from './eaters';
import {
  addPlanItems,
  checkPlanWeek,
  copyLastWeek,
  countPlanItemsForRecipe,
  countPlanItemsInWeek,
  loadWeekPlan,
  ownerPlannedForForecast,
  removePlanItem,
  setPlanItemEaters,
} from './plan';
import { ValidationError } from './errors';
import { addOtherUser, setup } from './test-helpers';

afterEach(closeTestDbs);

// Tuesday 15 Dec 2026, 10:00 in Johannesburg. The week starts Monday 14 Dec.
const NOW = new Date('2026-12-15T08:00:00Z');
const WEEK = '2026-12-14';

/** A one-portion recipe of `kcal` kcal (and 10 g protein) per portion. */
async function makeRecipe(db: Db, userId: string, name: string, kcal: number): Promise<string> {
  const [ing] = await db
    .insert(ingredient)
    .values({
      userId,
      name: `${name} stuff`,
      normName: `${name} stuff`.toLowerCase(),
      state: 'raw',
      kind: 'generic',
      kcal,
      proteinG: 10,
      carbsG: 0,
      fatG: 0,
      source: 'usda',
    })
    .returning({ id: ingredient.id });
  const [r] = await db.insert(recipe).values({ userId, name, portions: 1, ingredientText: '' }).returning({ id: recipe.id });
  await db.insert(recipeLine).values({
    recipeId: r.id,
    position: 0,
    sourceText: '100 g stuff',
    name: 'stuff',
    state: 'raw',
    grams: 100,
    ingredientId: ing.id,
  });
  return r.id;
}

async function addLog(db: Db, userId: string, day: string, kcal: number, planItemId: string | null = null) {
  const [row] = await db
    .insert(foodLog)
    .values({
      userId,
      day,
      loggedAt: NOW,
      source: 'manual',
      name: 'Logged',
      kcal,
      proteinG: 5,
      enteredUnit: 'kcal',
      enteredValue: kcal,
      planItemId,
    })
    .returning({ id: foodLog.id });
  return row.id;
}

async function world() {
  const { db, userId } = await setup();
  const [owner] = await listEaters(db, userId);
  return { db, userId, owner };
}

describe('planning', () => {
  it('adds a meal to three days in one call', async () => {
    const { db, userId, owner } = await world();
    const r = await makeRecipe(db, userId, 'Stew', 500);
    const ids = await addPlanItems(
      db,
      userId,
      { recipeId: r, slot: 'dinner', days: ['2026-12-14', '2026-12-16', '2026-12-18'], eaterIds: [owner.id] },
      NOW,
    );
    expect(ids).toHaveLength(3);
    const week = await loadWeekPlan(db, userId, WEEK, NOW);
    expect(week).toHaveLength(7);
    expect(week.map((d) => d.items.length)).toEqual([1, 0, 1, 0, 1, 0, 0]);
    expect(week[0].items[0]).toMatchObject({ recipeName: 'Stew', slot: 'dinner', status: 'planned', owner: { kcal: 500 } });
    expect(await countPlanItemsForRecipe(db, userId, r)).toBe(3);
    // A second meal in the same slot goes to the end.
    const [second] = await addPlanItems(db, userId, { recipeId: r, slot: 'dinner', days: ['2026-12-14'], eaterIds: [owner.id] }, NOW);
    const monday = (await loadWeekPlan(db, userId, WEEK, NOW))[0];
    expect(monday.items.map((i) => i.id)[1]).toBe(second);
  });

  it('rejects a week outside the window and a non-Monday', async () => {
    const { db, userId, owner } = await world();
    const r = await makeRecipe(db, userId, 'Stew', 500);
    const msg = 'You can plan up to 8 weeks back or ahead.';
    expect(checkPlanWeek('2027-02-08', NOW)).toBe('2027-02-08'); // 8 weeks ahead
    expect(checkPlanWeek('2026-10-19', NOW)).toBe('2026-10-19'); // 8 weeks back
    expect(() => checkPlanWeek('2027-02-15', NOW)).toThrowError(expect.objectContaining({ fields: { weekStart: msg } }));
    expect(() => checkPlanWeek('2026-10-12', NOW)).toThrowError(expect.objectContaining({ fields: { weekStart: msg } }));
    expect(() => checkPlanWeek('2026-12-15', NOW)).toThrowError(expect.objectContaining({ fields: { weekStart: msg } }));
    await expect(loadWeekPlan(db, userId, '2027-03-01', NOW)).rejects.toMatchObject({ fields: { weekStart: msg } });
    await expect(
      addPlanItems(db, userId, { recipeId: r, slot: 'lunch', days: ['2027-03-02'], eaterIds: [owner.id] }, NOW),
    ).rejects.toMatchObject({ fields: { days: msg } });
  });

  it('day totals match the rules', async () => {
    const { db, userId, owner } = await world();
    const sam = await addEater(db, userId, { name: 'Sam', factor: 1 });
    const day = '2026-12-16';
    const eat = async (slot: 'breakfast' | 'lunch' | 'dinner' | 'snack', kcal: number, eaterIds: string[]) =>
      (await addPlanItems(db, userId, { recipeId: await makeRecipe(db, userId, `M${slot}`, kcal), slot, days: [day], eaterIds }, NOW))[0];
    const confirmedItem = await eat('breakfast', 300, [owner.id]);
    await eat('lunch', 600, [owner.id]);
    const skippedItem = await eat('dinner', 800, [owner.id]);
    await eat('snack', 900, [sam.id]);
    await db.update(planItem).set({ skipped: true }).where(eq(planItem.id, skippedItem));
    await addLog(db, userId, day, 250, confirmedItem);
    await addLog(db, userId, day, 120);

    const d = (await loadWeekPlan(db, userId, WEEK, NOW))[2];
    expect(d.day).toBe(day);
    expect(d.items.map((i) => [i.slot, i.status])).toEqual([
      ['breakfast', 'confirmed'],
      ['lunch', 'planned'],
      ['dinner', 'skipped'],
      ['snack', 'planned'],
    ]);
    expect(d.items[0].owner?.kcal).toBe(250);
    expect(d.items[3].owner).toBeNull();
    expect(d.alsoLogged?.kcal).toBe(120);
    expect(d.total?.kcal).toBe(250 + 600 + 120);
    expect(d.total?.proteinG).toBe(5 + 10 + 5);
    expect((await loadWeekPlan(db, userId, WEEK, NOW))[3]).toMatchObject({ items: [], alsoLogged: null, total: null });
  });

  it('owner not eating gives owner null and portionsTotal of the others', async () => {
    const { db, userId } = await world();
    const sam = await addEater(db, userId, { name: 'Sam', factor: 0.8 });
    const r = await makeRecipe(db, userId, 'Stew', 500);
    await addPlanItems(db, userId, { recipeId: r, slot: 'dinner', days: ['2026-12-14'], eaterIds: [sam.id] }, NOW);
    const [item] = (await loadWeekPlan(db, userId, WEEK, NOW))[0].items;
    expect(item).toMatchObject({ owner: null, ownerEats: false, portionsTotal: 0.8 });
  });

  it('portionsTotal sums factors', async () => {
    const { db, userId, owner } = await world();
    const sam = await addEater(db, userId, { name: 'Sam', factor: 0.8 });
    const mia = await addEater(db, userId, { name: 'Mia', factor: 0.5 });
    const r = await makeRecipe(db, userId, 'Stew', 500);
    await addPlanItems(db, userId, { recipeId: r, slot: 'dinner', days: ['2026-12-14'], eaterIds: [owner.id, sam.id, mia.id] }, NOW);
    const [item] = (await loadWeekPlan(db, userId, WEEK, NOW))[0].items;
    expect(item.portionsTotal).toBe(2.3);
    expect(item.eaters.map((e) => e.name)).toEqual(['You', 'Sam', 'Mia']);
  });

  it('refuses removing a confirmed item', async () => {
    const { db, userId, owner } = await world();
    const sam = await addEater(db, userId, { name: 'Sam', factor: 1 });
    const r = await makeRecipe(db, userId, 'Stew', 500);
    const [id] = await addPlanItems(db, userId, { recipeId: r, slot: 'dinner', days: ['2026-12-14'], eaterIds: [owner.id, sam.id] }, NOW);
    await addLog(db, userId, '2026-12-14', 400, id);
    await expect(removePlanItem(db, userId, id)).rejects.toMatchObject({ fields: { form: 'Undo the confirm first.' } });
    await expect(setPlanItemEaters(db, userId, id, [sam.id], NOW)).rejects.toMatchObject({
      fields: { form: 'Undo the confirm first.' },
    });
    await expect(setPlanItemEaters(db, userId, id, [], NOW)).rejects.toMatchObject({ fields: { eaterIds: expect.any(String) } });
    await setPlanItemEaters(db, userId, id, [owner.id], NOW);
    expect((await loadWeekPlan(db, userId, WEEK, NOW))[0].items[0]).toMatchObject({ status: 'confirmed', portionsTotal: 1 });
  });

  it('removes a planned item', async () => {
    const { db, userId, owner } = await world();
    const r = await makeRecipe(db, userId, 'Stew', 500);
    const [id] = await addPlanItems(db, userId, { recipeId: r, slot: 'dinner', days: ['2026-12-14'], eaterIds: [owner.id] }, NOW);
    await removePlanItem(db, userId, id);
    expect(await countPlanItemsForRecipe(db, userId, r)).toBe(0);
  });
});

describe('copying a week', () => {
  it('copies last week', async () => {
    const { db, userId, owner } = await world();
    const sam = await addEater(db, userId, { name: 'Sam', factor: 1 });
    const r = await makeRecipe(db, userId, 'Stew', 500);
    const [a, b] = await addPlanItems(db, userId, { recipeId: r, slot: 'lunch', days: ['2026-12-08', '2026-12-10'], eaterIds: [owner.id] }, NOW);
    await addPlanItems(db, userId, { recipeId: r, slot: 'lunch', days: ['2026-12-08'], eaterIds: [owner.id] }, NOW);
    await db.update(planItem).set({ skipped: true }).where(eq(planItem.id, b));
    await addLog(db, userId, '2026-12-08', 400, a);
    await setPlanItemEaters(db, userId, a, [owner.id, sam.id], NOW);
    expect(await copyLastWeek(db, userId, WEEK, NOW)).toBe(3);
    const week = await loadWeekPlan(db, userId, WEEK, NOW);
    expect(week[1].items.map((i) => [i.status, i.eaters.map((e) => e.name)])).toEqual([
      ['planned', ['You', 'Sam']],
      ['planned', ['You']],
    ]);
    expect(week[3].items.map((i) => i.status)).toEqual(['planned']);
  });

  it('refuses to copy into a week with meals', async () => {
    const { db, userId, owner } = await world();
    const r = await makeRecipe(db, userId, 'Stew', 500);
    await addPlanItems(db, userId, { recipeId: r, slot: 'lunch', days: ['2026-12-15'], eaterIds: [owner.id] }, NOW);
    await expect(copyLastWeek(db, userId, WEEK, NOW)).rejects.toMatchObject({
      fields: { form: 'This week already has meals planned.' },
    });
  });

  it('copies across a year boundary', async () => {
    const { db, userId, owner } = await world();
    const r = await makeRecipe(db, userId, 'Stew', 500);
    await addPlanItems(db, userId, { recipeId: r, slot: 'dinner', days: ['2026-12-28', '2026-12-31'], eaterIds: [owner.id] }, NOW);
    expect(await copyLastWeek(db, userId, '2027-01-04', NOW)).toBe(2);
    const week = await loadWeekPlan(db, userId, '2027-01-04', NOW);
    expect(week.filter((d) => d.items.length).map((d) => d.day)).toEqual(['2027-01-04', '2027-01-07']);
  });

  it('copies from outside the window', async () => {
    const { db, userId, owner } = await world();
    const r = await makeRecipe(db, userId, 'Stew', 500);
    // Target 2026-12-14 is 8 weeks before 2027-02-08; the source week of 2026-12-07 is 9 weeks back.
    const nowFar = new Date('2027-02-09T08:00:00Z');
    const [src] = await db
      .insert(planItem)
      .values({ userId, day: '2026-12-07', slot: 'lunch', recipeId: r, position: 0 })
      .returning({ id: planItem.id });
    await db.insert(planItemEater).values({ planItemId: src.id, eaterId: owner.id });
    expect(await copyLastWeek(db, userId, '2026-12-14', nowFar)).toBe(1);
  });

  it('counts the meals in a week, also outside the window, so the page knows when to offer a copy', async () => {
    const { db, userId, owner } = await world();
    const otherId = await addOtherUser(db);
    const r = await makeRecipe(db, userId, 'Stew', 500);
    await addPlanItems(db, userId, { recipeId: r, slot: 'lunch', days: ['2026-12-14', '2026-12-20'], eaterIds: [owner.id] }, NOW);
    await addPlanItems(db, userId, { recipeId: r, slot: 'lunch', days: ['2026-12-21'], eaterIds: [owner.id] }, NOW);
    expect(await countPlanItemsInWeek(db, userId, WEEK)).toBe(2);
    expect(await countPlanItemsInWeek(db, userId, '2026-12-07')).toBe(0);
    expect(await countPlanItemsInWeek(db, userId, '2025-12-01')).toBe(0);
    expect(await countPlanItemsInWeek(db, otherId, WEEK)).toBe(0);
    await expect(countPlanItemsInWeek(db, userId, '2026-12-15')).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('forecast feed', () => {
  it('ownerPlannedForForecast leaves out confirmed items and items the owner does not eat', async () => {
    const { db, userId, owner } = await world();
    const sam = await addEater(db, userId, { name: 'Sam', factor: 1 });
    const mk = async (slot: 'breakfast' | 'lunch' | 'dinner', kcal: number, eaterIds: string[]) =>
      (await addPlanItems(db, userId, { recipeId: await makeRecipe(db, userId, slot, kcal), slot, days: ['2026-12-16'], eaterIds }, NOW))[0];
    const confirmed = await mk('breakfast', 300, [owner.id]);
    const lunch = await mk('lunch', 600, [owner.id]);
    await mk('dinner', 700, [sam.id]);
    await addLog(db, userId, '2026-12-16', 250, confirmed);
    await db.update(planItem).set({ skipped: true }).where(eq(planItem.id, lunch));
    expect(await ownerPlannedForForecast(db, userId, WEEK)).toEqual([
      { day: '2026-12-16', slot: 'lunch', kcal: 600, nutrition: expect.objectContaining({ kcal: 600 }), skipped: true },
    ]);
  });
});
