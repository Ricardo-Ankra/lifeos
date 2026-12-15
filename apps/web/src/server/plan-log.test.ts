import { afterEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, ingredient, planItemEater, recipe, recipeLine } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { addEater, listEaters, updateEater } from './eaters';
import { NotFoundError, ValidationError } from './errors';
import { deleteFoodEntry } from './food-log';
import { addPlanItems, loadWeekPlan } from './plan';
import { confirmPlanItem, logPlanItemPortion, skipPlanItem, undoConfirm, unskipPlanItem } from './plan-log';
import { addOtherUser, setup } from './test-helpers';

afterEach(closeTestDbs);

// Tuesday 15 Dec 2026, 10:00 in Johannesburg. The week starts Monday 14 Dec.
const NOW = new Date('2026-12-15T08:00:00Z');
const WEEK = '2026-12-14';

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

async function world(kcal = 600) {
  const { db, userId } = await setup();
  const [owner] = await listEaters(db, userId);
  const recipeId = await makeRecipe(db, userId, 'Stew', kcal);
  const plan = async (day: string, slot: 'breakfast' | 'lunch' | 'dinner' = 'dinner', eaterIds = [owner.id]) =>
    (await addPlanItems(db, userId, { recipeId, slot, days: [day], eaterIds }, NOW))[0];
  const logs = () => db.select().from(foodLog).where(eq(foodLog.userId, userId));
  return { db, userId, owner, plan, logs };
}

const message = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (err) {
    if (err instanceof ValidationError) return Object.values(err.fields)[0];
    throw err;
  }
  throw new Error('expected a refusal');
};

describe('confirm', () => {
  it("confirms the owner's portion", async () => {
    const { db, userId, plan, logs } = await world();
    const id = await plan('2026-12-15');
    const { logId } = await confirmPlanItem(db, userId, id, NOW);
    const rows = await logs();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: logId, source: 'planned', kcal: 600, planItemId: id, day: '2026-12-15' });
  });

  it('confirms an owner factor of 0.3', async () => {
    const { db, userId, owner, plan, logs } = await world();
    await updateEater(db, userId, owner.id, { factor: 0.3 });
    const id = await plan('2026-12-15');
    const before = (await loadWeekPlan(db, userId, WEEK, NOW)).flatMap((d) => d.items).find((i) => i.id === id);
    await confirmPlanItem(db, userId, id, NOW);
    const [row] = await logs();
    expect(row.kcal).toBe(before?.owner?.kcal);
    expect(row.name).toBe('Stew, 0.3 portions');
  });

  it('confirming twice gives one entry', async () => {
    const { db, userId, plan, logs } = await world();
    const id = await plan('2026-12-15');
    const a = await confirmPlanItem(db, userId, id, NOW);
    const b = await confirmPlanItem(db, userId, id, NOW);
    expect(b.logId).toBe(a.logId);
    const id2 = await plan('2026-12-14');
    const [c, d] = await Promise.all([confirmPlanItem(db, userId, id2, NOW), confirmPlanItem(db, userId, id2, NOW)]);
    expect(c.logId).toBe(d.logId);
    expect(await logs()).toHaveLength(2);
  });

  it('confirm uses the log day, not the calendar day', async () => {
    const { db, userId, plan } = await world();
    const wed = await plan('2026-12-16');
    const thu = await plan('2026-12-17', 'breakfast');
    const late = new Date('2026-12-16T23:30:00Z');
    await expect(confirmPlanItem(db, userId, wed, late)).resolves.toBeTruthy();
    expect(await message(confirmPlanItem(db, userId, thu, late))).toBe('You can confirm a meal on its day or later.');
  });

  it('refuses a future day, a skipped item and an item the owner does not eat', async () => {
    const { db, userId, owner, plan } = await world();
    const future = await plan('2026-12-18');
    expect(await message(confirmPlanItem(db, userId, future, NOW))).toBe('You can confirm a meal on its day or later.');
    const skipped = await plan('2026-12-15', 'lunch');
    await skipPlanItem(db, userId, skipped, NOW);
    expect(await message(confirmPlanItem(db, userId, skipped, NOW))).toBe('Undo the skip first.');
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    const kidOnly = await plan('2026-12-15', 'breakfast', [kid.id]);
    expect(await message(confirmPlanItem(db, userId, kidOnly, NOW))).toBe("You're not eating this one.");
    expect(await message(logPlanItemPortion(db, userId, kidOnly, 1, NOW))).toBe("You're not eating this one.");
    await db.delete(planItemEater).where(and(eq(planItemEater.planItemId, kidOnly), eq(planItemEater.eaterId, owner.id)));
  });

  it("refuses another owner's item", async () => {
    const { db, plan } = await world();
    const id = await plan('2026-12-15');
    const other = await addOtherUser(db);
    await expect(confirmPlanItem(db, other, id, NOW)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('log a different portion', () => {
  it('logs 1.5 portions, then refuses a second call', async () => {
    const { db, userId, plan, logs } = await world();
    const id = await plan('2026-12-15');
    await logPlanItemPortion(db, userId, id, 1.5, NOW);
    const [row] = await logs();
    expect(row).toMatchObject({ kcal: 900, planItemId: id, source: 'planned' });
    expect(await message(logPlanItemPortion(db, userId, id, 2, NOW))).toBe('Undo the confirm first.');
  });

  it('keeps the portion limits', async () => {
    const { db, userId, plan } = await world();
    const id = await plan('2026-12-15');
    expect(await message(logPlanItemPortion(db, userId, id, 11, NOW))).toBe('Choose 0.1 to 10 portions.');
  });
});

describe('undo, skip and unskip', () => {
  it('undo returns it to planned', async () => {
    const { db, userId, plan, logs } = await world();
    const id = await plan('2026-12-15');
    await confirmPlanItem(db, userId, id, NOW);
    await undoConfirm(db, userId, id);
    expect(await logs()).toHaveLength(0);
    const item = (await loadWeekPlan(db, userId, WEEK, NOW)).flatMap((d) => d.items).find((i) => i.id === id);
    expect(item?.status).toBe('planned');
    await expect(undoConfirm(db, userId, id)).resolves.toBeUndefined();
  });

  it('deleting the entry has the same effect', async () => {
    const { db, userId, plan } = await world();
    const id = await plan('2026-12-15');
    const { logId } = await confirmPlanItem(db, userId, id, NOW);
    await deleteFoodEntry(db, userId, logId);
    const item = (await loadWeekPlan(db, userId, WEEK, NOW)).flatMap((d) => d.items).find((i) => i.id === id);
    expect(item?.status).toBe('planned');
  });

  it('skips and unskips', async () => {
    const { db, userId, plan } = await world();
    const id = await plan('2026-12-15');
    const status = async () =>
      (await loadWeekPlan(db, userId, WEEK, NOW)).flatMap((d) => d.items).find((i) => i.id === id)?.status;
    await skipPlanItem(db, userId, id, NOW);
    expect(await status()).toBe('skipped');
    await unskipPlanItem(db, userId, id);
    expect(await status()).toBe('planned');
  });

  it('cannot skip a confirmed item', async () => {
    const { db, userId, plan } = await world();
    const id = await plan('2026-12-15');
    await confirmPlanItem(db, userId, id, NOW);
    expect(await message(skipPlanItem(db, userId, id, NOW))).toBe('Undo the confirm first.');
  });
});
