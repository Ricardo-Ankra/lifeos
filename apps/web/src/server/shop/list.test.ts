import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  foodLog,
  ingredient,
  ingredientProduct,
  planItem,
  planItemEater,
  priceRun,
  product,
  recipe,
  recipeLine,
  shopMark,
} from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { NotFoundError, ValidationError } from '../errors';
import { addEater, listEaters } from '../eaters';
import { addOtherUser, setup } from '../test-helpers';
import { loadShoppingList, rawCandidates, setBoughtAsIs, setGramsPerItem, setMark, setRawLink, suggestRawYield } from './list';
import { createFakeShopAi, type ShopAi } from './shop-ai';
import type { ShopServices } from './services';
import { createFakeShopClient } from '@/shops/woolworths/client-fake';

// Tuesday 15 Dec 2026. The week starts Monday 14 Dec.
const NOW = new Date('2026-12-15T08:00:00Z');
const WEEK = '2026-12-14';
const PANTRY = '/browse/food-south-africa/pantry/oats';
const DAIRY = '/browse/food-south-africa/milk-dairy-eggs/eggs';
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe('shopping list', () => {
  let db: Db;
  let userId: string;
  let ownerId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    ownerId = (await listEaters(db, userId))[0].id;
  });
  afterEach(closeTestDbs);

  async function ing(
    name: string,
    over: Partial<typeof ingredient.$inferInsert> = {},
    owner = userId,
  ): Promise<string> {
    const [row] = await db
      .insert(ingredient)
      .values({
        userId: owner,
        name,
        normName: `${name.toLowerCase()}-${over.state ?? 'na'}`,
        state: 'na',
        kind: 'generic',
        kcal: 100,
        proteinG: 1,
        carbsG: 1,
        fatG: 1,
        source: 'estimate',
        ...over,
      })
      .returning({ id: ingredient.id });
    return row.id;
  }

  type L = { ingredientId?: string | null; grams?: number | null; quantity?: number | null; unit?: string | null; name?: string };
  async function rec(name: string, portions: number, lines: L[]): Promise<string> {
    const [r] = await db.insert(recipe).values({ userId, name, portions, ingredientText: '' }).returning({ id: recipe.id });
    await db.insert(recipeLine).values(
      lines.map((l, i) => ({
        recipeId: r.id,
        position: i,
        sourceText: l.name ?? `line ${i}`,
        name: l.name ?? `line ${i}`,
        state: 'na' as const,
        quantity: l.quantity ?? null,
        unit: l.unit ?? null,
        grams: l.grams === undefined ? 100 : l.grams,
        ingredientId: l.ingredientId === undefined ? null : l.ingredientId,
      })),
    );
    return r.id;
  }

  async function plan(recipeId: string, day: string, eaterIds: string[] = [ownerId], skipped = false) {
    const [p] = await db
      .insert(planItem)
      .values({ userId, day, slot: 'dinner', recipeId, position: 0, skipped })
      .returning({ id: planItem.id });
    await db.insert(planItemEater).values(eaterIds.map((eaterId) => ({ planItemId: p.id, eaterId })));
    return p.id;
  }

  async function prod(
    id: string,
    over: Partial<typeof product.$inferInsert> = {},
    link?: { ingredientId: string; preferred?: boolean },
  ): Promise<string> {
    const [row] = await db
      .insert(product)
      .values({
        shop: 'woolworths',
        shopProductId: id,
        name: id,
        packAmount: 1000,
        packUnit: 'g',
        priceCents: 5000,
        priceSource: 'shop',
        checkedAt: NOW,
        categoryPath: PANTRY,
        pagePath: `/prod/${id}`,
        ...over,
      })
      .returning({ id: product.id });
    if (link) {
      await db
        .insert(ingredientProduct)
        .values({ userId, ingredientId: link.ingredientId, productId: row.id, preferred: link.preferred ?? true });
    }
    return row.id;
  }

  const load = () => loadShoppingList(db, userId, WEEK, NOW);
  const lines = async () => (await load()).groups.flatMap((g) => g.lines);
  const one = async (name: string) => (await lines()).find((l) => l.name === name)!;

  it('scales by eaters and portions', async () => {
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    const mince = await ing('Mince');
    const r = await rec('Bolognese', 4, [{ ingredientId: mince, grams: 400 }]);
    await plan(r, '2026-12-15', [ownerId, kid.id]);
    expect((await one('Mince')).needed).toBeCloseTo(150);
  });

  it('sums one ingredient across meals', async () => {
    const mince = await ing('Mince');
    const r = await rec('Meal', 1, [{ ingredientId: mince, grams: 200 }]);
    await plan(r, '2026-12-14');
    await plan(r, '2026-12-20');
    expect((await one('Mince')).needed).toBeCloseTo(400);
  });

  it('skipped meals add nothing, confirmed ones do', async () => {
    const mince = await ing('Mince');
    const r = await rec('Meal', 1, [{ ingredientId: mince, grams: 200 }]);
    await plan(r, '2026-12-14', [ownerId], true);
    const confirmed = await plan(r, '2026-12-15');
    await db.insert(foodLog).values({
      userId,
      day: '2026-12-15',
      loggedAt: NOW,
      source: 'manual',
      name: 'Meal',
      kcal: 500,
      enteredUnit: 'kcal',
      enteredValue: 500,
      planItemId: confirmed,
    });
    expect((await one('Mince')).needed).toBeCloseTo(200);
  });

  it('converts cooked rice to raw', async () => {
    const raw = await ing('Rice', { state: 'raw' });
    const cooked = await ing('Cooked rice', { state: 'cooked', rawIngredientId: raw, rawGramsPer100Cooked: 35 });
    const r = await rec('Meal', 1, [{ ingredientId: cooked, grams: 300 }]);
    await plan(r, '2026-12-15');
    const list = await lines();
    expect(list.map((l) => l.name)).toEqual(['Rice']);
    expect(list[0].needed).toBeCloseTo(105);
  });

  it('a cooked line without raw weight is not on the list', async () => {
    const cooked = await ing('Cooked rice', { state: 'cooked' });
    const r = await rec('Meal', 1, [{ ingredientId: cooked, grams: 300, name: '300 g cooked rice' }]);
    await plan(r, '2026-12-15');
    const list = await load();
    expect(list.groups).toEqual([]);
    expect(list.notOnList).toEqual([
      { kind: 'set-raw-weight', text: '300 g cooked rice', recipeName: 'Meal', ingredientId: cooked },
    ]);
  });

  it('bought as is keeps the cooked ingredient', async () => {
    const cooked = await ing('Cooked beans', { state: 'cooked', boughtAsIs: true });
    const r = await rec('Meal', 1, [{ ingredientId: cooked, grams: 250 }]);
    await plan(r, '2026-12-15');
    const l = await one('Cooked beans');
    expect(l.needed).toBeCloseTo(250);
  });

  it('lines without ingredient or grams are not on the list', async () => {
    const salt = await ing('Salt');
    const r = await rec('Meal', 1, [
      { ingredientId: null, name: 'a pinch of magic' },
      { ingredientId: salt, grams: null, name: 'salt to taste' },
    ]);
    await plan(r, '2026-12-15');
    const list = await load();
    expect(list.groups).toEqual([]);
    expect(list.notOnList.map((n) => n.kind).sort()).toEqual(['no-grams', 'no-ingredient']);
  });

  it('prices the cheapest packs and totals', async () => {
    const oats = await ing('Oats');
    const r = await rec('Porridge', 1, [{ ingredientId: oats, grams: 1200 }]);
    await plan(r, '2026-12-15');
    await prod('oats500', { packAmount: 500, priceCents: 3000 }, { ingredientId: oats, preferred: true });
    await prod('oats1k', { packAmount: 1000, priceCents: 5000 }, { ingredientId: oats, preferred: false });
    const list = await load();
    const l = list.groups[0].lines[0];
    expect(l.priceCents).toBe(8000);
    expect(l.aisle).toBe('Pantry');
    expect(l.picks.map((p) => p.count).sort()).toEqual([1, 1]);
    expect(list.totalCents).toBe(8000);
    expect(list.notPriced).toBe(0);
  });

  it('unsized and uncounted products are not priced', async () => {
    const flour = await ing('Flour');
    const eggs = await ing('Eggs');
    const r = await rec('Bake', 1, [
      { ingredientId: flour, grams: 100 },
      { ingredientId: eggs, grams: 100 },
    ]);
    await plan(r, '2026-12-15');
    await prod('flour', { packAmount: null, packUnit: null }, { ingredientId: flour });
    await prod('eggs18', { packAmount: 18, packUnit: 'each', categoryPath: DAIRY }, { ingredientId: eggs });
    const list = await load();
    expect((await one('Flour')).problem).toBe('set-pack-size');
    expect((await one('Eggs')).problem).toBe('set-grams-per-item');
    expect(list.notPriced).toBe(2);
    expect(list.totalCents).toBe(0);
  });

  it('a link with no product gives pick-product', async () => {
    const salt = await ing('Salt');
    await plan(await rec('Meal', 1, [{ ingredientId: salt }]), '2026-12-15');
    const l = await one('Salt');
    expect(l.problem).toBe('pick-product');
    expect(l.aisle).toBe('Other');
  });

  it('eggs use grams per item from the recipe', async () => {
    const eggs = await ing('Eggs');
    const r = await rec('Omelette', 1, [{ ingredientId: eggs, grams: 100, quantity: 2, unit: 'large' }]);
    await plan(r, '2026-12-15');
    await prod('eggs18', { packAmount: 18, packUnit: 'each', priceCents: 6000, categoryPath: DAIRY }, { ingredientId: eggs });
    const l = await one('Eggs');
    expect(l.unit).toBe('each');
    expect(l.needed).toBeCloseTo(2);
    expect(l.picks).toHaveLength(1);
    expect(l.picks[0].count).toBe(1);
    expect(l.priceCents).toBe(6000);
    expect(l.aisle).toBe('Dairy and eggs');
  });

  it('already have leaves the total; ticked stays', async () => {
    const oats = await ing('Oats');
    const milk = await ing('Milk');
    const r = await rec('Meal', 1, [
      { ingredientId: oats, grams: 500 },
      { ingredientId: milk, grams: 500 },
    ]);
    await plan(r, '2026-12-15');
    await prod('oats', { priceCents: 3000 }, { ingredientId: oats });
    await prod('milk', { priceCents: 2000 }, { ingredientId: milk });
    await setMark(db, userId, WEEK, oats, { alreadyHave: true }, NOW);
    await setMark(db, userId, WEEK, milk, { ticked: true }, NOW);
    const list = await load();
    expect(list.totalCents).toBe(2000);
    const [group] = list.groups;
    expect(group.lines.map((l) => l.name)).toEqual(['Milk', 'Oats']);
    expect(group.lines[0].ticked).toBe(true);
    expect(group.lines[1].alreadyHave).toBe(true);
    // A later mark of one kind keeps the other.
    await setMark(db, userId, WEEK, milk, { alreadyHave: false }, NOW);
    expect((await one('Milk')).ticked).toBe(true);
  });

  it('marks survive plan changes', async () => {
    const oats = await ing('Oats');
    const r = await rec('Meal', 1, [{ ingredientId: oats, grams: 500 }]);
    const a = await plan(r, '2026-12-15');
    const b = await plan(r, '2026-12-16');
    await prod('oats', {}, { ingredientId: oats });
    await setMark(db, userId, WEEK, oats, { ticked: true }, NOW);
    await db.delete(planItem).where(eq(planItem.id, a));
    expect((await one('Oats')).ticked).toBe(true);
    await db.delete(planItem).where(eq(planItem.id, b));
    const list = await load();
    expect(list.groups).toEqual([]);
    expect(list.hasMeals).toBe(false);
    expect(await db.select().from(shopMark)).toHaveLength(1);
  });

  it('old prices ask to be checked', async () => {
    const oats = await ing('Oats');
    const jam = await ing('Jam');
    const r = await rec('Meal', 1, [
      { ingredientId: oats, grams: 500 },
      { ingredientId: jam, grams: 100 },
    ]);
    await plan(r, '2026-12-15');
    await prod('oats', { checkedAt: daysAgo(4), priceSource: 'shop' }, { ingredientId: oats });
    await prod('jam', { checkedAt: daysAgo(15), priceSource: 'typed' }, { ingredientId: jam });
    expect((await one('Oats')).checkPrice).toBe(true);
    expect((await one('Jam')).checkPrice).toBe(true);
  });

  it('recent prices do not ask to be checked', async () => {
    const oats = await ing('Oats');
    const jam = await ing('Jam');
    const r = await rec('Meal', 1, [
      { ingredientId: oats, grams: 500 },
      { ingredientId: jam, grams: 100 },
    ]);
    await plan(r, '2026-12-15');
    await prod('oats', { checkedAt: daysAgo(2), priceSource: 'shop' }, { ingredientId: oats });
    await prod('jam', { checkedAt: daysAgo(10), priceSource: 'typed' }, { ingredientId: jam });
    expect((await one('Oats')).checkPrice).toBe(false);
    expect((await one('Jam')).checkPrice).toBe(false);
  });

  it('groups follow the aisle order and lastRefresh is the latest ok run', async () => {
    const eggs = await ing('Eggs');
    const oats = await ing('Oats');
    const r = await rec('Meal', 1, [
      { ingredientId: oats, grams: 500 },
      { ingredientId: eggs, grams: 100, quantity: 2, unit: '' },
    ]);
    await plan(r, '2026-12-15');
    await prod('oats', {}, { ingredientId: oats });
    await prod('eggs', { packAmount: 6, packUnit: 'each', categoryPath: DAIRY }, { ingredientId: eggs });
    await db.insert(priceRun).values([
      { shop: 'woolworths', kind: 'daily', finishedAt: daysAgo(2), outcome: 'ok' },
      { shop: 'woolworths', kind: 'daily', finishedAt: daysAgo(1), outcome: 'ok' },
      { shop: 'woolworths', kind: 'daily', finishedAt: daysAgo(0), outcome: 'blocked' },
      { shop: 'woolworths', kind: 'daily', finishedAt: null, outcome: 'ok' },
    ]);
    const list = await load();
    expect(list.groups.map((g) => g.aisle)).toEqual(['Dairy and eggs', 'Pantry']);
    expect(list.lastRefresh?.getTime()).toBe(daysAgo(1).getTime());
  });

  it('an empty week says it has no meals', async () => {
    const list = await load();
    expect(list.hasMeals).toBe(false);
    expect(list.groups).toEqual([]);
    expect(list.lastRefresh).toBeNull();
  });

  it('a week outside the window is refused', async () => {
    await expect(loadShoppingList(db, userId, '2028-01-03', NOW)).rejects.toBeInstanceOf(ValidationError);
    await expect(loadShoppingList(db, userId, '2026-12-15', NOW)).rejects.toBeInstanceOf(ValidationError);
    await expect(setMark(db, userId, '2028-01-03', await ing('X'), { ticked: true }, NOW)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('keeps other owners out', async () => {
    const other = await addOtherUser(db);
    const theirs = await ing('Theirs', {}, other);
    await expect(setMark(db, userId, WEEK, theirs, { ticked: true }, NOW)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setGramsPerItem(db, userId, theirs, 50)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setBoughtAsIs(db, userId, theirs, true)).rejects.toBeInstanceOf(NotFoundError);
  });

  describe('setters', () => {
    const services = (ai: ShopAi): ShopServices => ({ client: createFakeShopClient(), ai });

    it('suggestRawYield uses the AI and rejects out-of-range answers', async () => {
      const raw = await ing('Rice', { state: 'raw' });
      const cooked = await ing('Cooked rice', { state: 'cooked' });
      expect(await suggestRawYield(db, userId, services(createFakeShopAi()), cooked, raw)).toBe(35);
      const wild = (n: number | null): ShopAi => ({ ...createFakeShopAi(), rawYield: async () => n });
      expect(await suggestRawYield(db, userId, services(wild(500)), cooked, raw)).toBeNull();
      expect(await suggestRawYield(db, userId, services(wild(9)), cooked, raw)).toBeNull();
      expect(await suggestRawYield(db, userId, services(wild(null)), cooked, raw)).toBeNull();
    });

    it('setRawLink saves in range and rejects the rest', async () => {
      const raw = await ing('Rice', { state: 'raw' });
      const cooked = await ing('Cooked rice', { state: 'cooked' });
      await setRawLink(db, userId, cooked, raw, 35.5);
      const [row] = await db.select().from(ingredient).where(eq(ingredient.id, cooked));
      expect(row.rawIngredientId).toBe(raw);
      expect(row.rawGramsPer100Cooked).toBe(35.5);
      for (const bad of [9, 301, 35.55, Number.NaN]) {
        await expect(setRawLink(db, userId, cooked, raw, bad)).rejects.toMatchObject({
          fields: { grams: 'Enter grams from 10 to 300.' },
        });
      }
      await expect(setRawLink(db, userId, cooked, cooked, 35)).rejects.toBeInstanceOf(NotFoundError);
      await expect(setRawLink(db, userId, raw, cooked, 35)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('setGramsPerItem rejects 0 and 2,001', async () => {
      const eggs = await ing('Eggs');
      for (const bad of [0, 2001]) {
        await expect(setGramsPerItem(db, userId, eggs, bad)).rejects.toMatchObject({
          fields: { grams: 'Enter grams from 1 to 2,000.' },
        });
      }
      await setGramsPerItem(db, userId, eggs, 60);
      const [row] = await db.select().from(ingredient).where(eq(ingredient.id, eggs));
      expect(row.gramsPerItem).toBe(60);
    });

    it('rawCandidates lists raw ingredients sharing a word', async () => {
      const cooked = await ing('Cooked basmati rice', { state: 'cooked' });
      await ing('Basmati rice', { state: 'raw' });
      await ing('Rice', { state: 'raw' });
      await ing('Oats', { state: 'raw' });
      expect((await rawCandidates(db, userId, cooked)).map((c) => c.name)).toEqual(['Basmati rice', 'Rice']);
    });
  });
});
