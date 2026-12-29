import { afterEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, planItem, planItemEater } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { addEater, listEaters, updateEater } from './eaters';
import { NotFoundError, ValidationError } from './errors';
import { deleteFoodEntry } from './food-log';
import { addPlanItems, loadWeekPlan } from './plan';
import {
  confirmPlanItem,
  logPlanItemPortion,
  PLAN_CHANGED,
  replacePlanItems,
  skipPlanItem,
  undoConfirm,
  unskipPlanItem,
} from './plan-log';
import { addFibreRecipe, addOtherUser, addTestRecipe, BEANS_AND_WRAP, setup } from './test-helpers';

afterEach(closeTestDbs);

// Tuesday 15 Dec 2026, 10:00 in Johannesburg. The week starts Monday 14 Dec.
const NOW = new Date('2026-12-15T08:00:00Z');
const WEEK = '2026-12-14';

async function world(kcal = 600) {
  const { db, userId } = await setup();
  const [owner] = await listEaters(db, userId);
  const recipeId = await addTestRecipe(db, userId, 'Stew', kcal);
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

  it('confirming a planned meal stores both fibre figures', async () => {
    const { db, userId, owner, logs } = await world();
    const recipeId = await addFibreRecipe(db, userId, 'Bean wrap', 2, BEANS_AND_WRAP);
    const [id] = await addPlanItems(db, userId, { recipeId, slot: 'dinner', days: ['2026-12-15'], eaterIds: [owner.id] }, NOW);
    await confirmPlanItem(db, userId, id, NOW);
    const [row] = await logs();
    expect(row.fibreG).toBeCloseTo(7.4, 9);
    expect(row.fibreUnknownKcal).toBeCloseTo(55, 9);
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

describe('replace planned meals', () => {
  const TODAY = '2026-12-15';
  const item = async (db: Db, userId: string, id: string) =>
    (await loadWeekPlan(db, userId, WEEK, NOW)).flatMap((d) => d.items).find((i) => i.id === id);
  const LONG_AGO = new Date('2026-01-01T00:00:00Z');
  /** Sets the meal's updatedAt far back, so a change to it shows. */
  const age = (db: Db, id: string) => db.update(planItem).set({ updatedAt: LONG_AGO }).where(eq(planItem.id, id));
  const touched = async (db: Db, id: string) =>
    (await db.select({ at: planItem.updatedAt }).from(planItem).where(eq(planItem.id, id)))[0].at > LONG_AGO;

  it('skips a meal only the owner eats, inside a transaction', async () => {
    const { db, userId, plan } = await world();
    const id = await plan(TODAY, 'lunch');
    await age(db, id);
    await db.transaction((tx) => replacePlanItems(tx, userId, [id], TODAY));
    expect(await item(db, userId, id)).toMatchObject({ status: 'skipped', ownerEats: true });
    expect(await touched(db, id)).toBe(true);
  });

  it('takes only the owner off a shared meal', async () => {
    const { db, userId, owner, plan } = await world();
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    const id = await plan(TODAY, 'lunch', [owner.id, kid.id]);
    await age(db, id);
    await db.transaction((tx) => replacePlanItems(tx, userId, [id], TODAY));
    const after = await item(db, userId, id);
    expect(after).toMatchObject({ status: 'planned', ownerEats: false });
    expect(after?.eaters.map((e) => e.id)).toEqual([kid.id]);
    expect(await touched(db, id)).toBe(true);
  });

  it('ignores repeats and refuses more than ten', async () => {
    const { db, userId, plan } = await world();
    const id = await plan(TODAY, 'lunch');
    const other = await plan(TODAY, 'dinner');
    await db.transaction((tx) => replacePlanItems(tx, userId, Array.from({ length: 12 }, () => id), TODAY));
    expect((await item(db, userId, id))?.status).toBe('skipped');
    const many = [other, ...Array.from({ length: 10 }, () => crypto.randomUUID())];
    expect(await message(db.transaction((tx) => replacePlanItems(tx, userId, many, TODAY)))).toBe(PLAN_CHANGED);
    expect((await item(db, userId, other))?.status).toBe('planned');
    await expect(db.transaction((tx) => replacePlanItems(tx, userId, [], TODAY))).resolves.toBeUndefined();
  });

  it('accepts exactly ten meals', async () => {
    const { db, userId, plan } = await world();
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push(await plan(TODAY, 'lunch'));
    await db.transaction((tx) => replacePlanItems(tx, userId, ids, TODAY));
    for (const id of ids) expect((await item(db, userId, id))?.status).toBe('skipped');
  });

  it('refuses a malformed id as a changed plan', async () => {
    const { db, userId, plan } = await world();
    const id = await plan(TODAY, 'lunch');
    for (const ids of [['nope'], [id, 'nope'], [id, 42]]) {
      const replacing = ids as string[];
      expect(await message(db.transaction((tx) => replacePlanItems(tx, userId, replacing, TODAY)))).toBe(PLAN_CHANGED);
    }
    expect((await item(db, userId, id))?.status).toBe('planned');
  });

  it.each([
    ['on another day', async (w: Awaited<ReturnType<typeof world>>) => w.plan('2026-12-14', 'lunch')],
    [
      'confirmed',
      async (w: Awaited<ReturnType<typeof world>>) => {
        const id = await w.plan(TODAY, 'lunch');
        await confirmPlanItem(w.db, w.userId, id, NOW);
        return id;
      },
    ],
    [
      'skipped',
      async (w: Awaited<ReturnType<typeof world>>) => {
        const id = await w.plan(TODAY, 'lunch');
        await skipPlanItem(w.db, w.userId, id, NOW);
        return id;
      },
    ],
    [
      'removed',
      async (w: Awaited<ReturnType<typeof world>>) => {
        const id = await w.plan(TODAY, 'lunch');
        await w.db.delete(planItem).where(eq(planItem.id, id));
        return id;
      },
    ],
    [
      'not eaten by the owner',
      async (w: Awaited<ReturnType<typeof world>>) => {
        const kid = await addEater(w.db, w.userId, { name: 'Kid', factor: 0.5 });
        return w.plan(TODAY, 'lunch', [kid.id]);
      },
    ],
    [
      "another owner's",
      async (w: Awaited<ReturnType<typeof world>>) => {
        const id = await w.plan(TODAY, 'lunch');
        await w.db.update(planItem).set({ userId: await addOtherUser(w.db) }).where(eq(planItem.id, id));
        return id;
      },
    ],
  ])('refuses a meal %s and changes nothing', async (_, make) => {
    const w = await world();
    const bad = await make(w);
    const good = await w.plan(TODAY, 'dinner');
    expect(await message(w.db.transaction((tx) => replacePlanItems(tx, w.userId, [good, bad], TODAY)))).toBe(
      PLAN_CHANGED,
    );
    expect(await item(w.db, w.userId, good)).toMatchObject({ status: 'planned', ownerEats: true });
  });
});
