import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, product, type NutritionSource } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { ShopBlockedError, ShopUnavailableError, type ShopClient } from '@/shops/woolworths/client';
import { createFakeShopClient } from '@/shops/woolworths/client-fake';
import { fillFibre, type FillServices } from './fibre-fill';
import { MealAiUnavailableError, type MealAi, type ResolveItem } from './meal-ai';
import { createFakeMealAi } from './meal-ai-fake';
import { updateFood } from './my-foods';
import { setup } from './test-helpers';
import { UsdaUnavailableError, type UsdaClient } from './usda';

const NOW = new Date('2026-12-30T04:00:00Z');
const FIGURES = { kcal: 100, proteinG: 5, carbsG: 10, fatG: 4 };
const now = () => NOW;

type Says = number | null | undefined;

/** Answers every item with the fibre `says` gives for its name; undefined leaves the item out. */
function aiSaying(says: (name: string) => Says): { ai: MealAi; asked: ResolveItem[][] } {
  const asked: ResolveItem[][] = [];
  return {
    asked,
    ai: {
      ...createFakeMealAi(),
      async resolve(items) {
        asked.push(items);
        return items.flatMap(({ key, name }) => {
          const fibreG = says(name);
          return fibreG === undefined ? [] : [{ key, fdcId: null, estimate: { ...FIGURES, kcal: 999, fibreG } }];
        });
      },
    },
  };
}

/** `figureOf` gives a food's fibre, or undefined for a food USDA no longer has. */
function usdaWith(figureOf: (fdcId: number) => Says | Promise<Says>): { usda: UsdaClient; gets: number[] } {
  const gets: number[] = [];
  return {
    gets,
    usda: {
      search: async () => [],
      async get(fdcId) {
        gets.push(fdcId);
        const fibreG = await figureOf(fdcId);
        return fibreG === undefined
          ? null
          : { fdcId, description: 'Food', dataType: 'Foundation', per100g: { ...FIGURES, kcal: 999, fibreG } };
      },
    },
  };
}

/** `figureOf` gives the fibre on a page, or undefined for a page without a nutrition table. */
function shopWith(figureOf: (path: string) => Says | Promise<Says>): { shop: ShopClient; reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    shop: {
      ...createFakeShopClient(),
      async getProduct(path) {
        reads.push(path);
        const fibreG = await figureOf(path);
        const per100g = fibreG === undefined ? null : { ...FIGURES, kcal: 999, fibreG };
        return { shopProductId: path, name: 'Pack', per100g, product: null };
      },
    },
  };
}

describe('fillFibre', () => {
  let db: Db;
  let userId: string;
  let made = 0;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    made = 0;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeTestDbs();
  });

  async function add(name: string, over: Partial<typeof ingredient.$inferInsert> = {}): Promise<string> {
    made += 1;
    const [row] = await db
      .insert(ingredient)
      .values({
        userId,
        name,
        normName: name.toLowerCase(),
        state: 'na',
        kind: 'generic',
        ...FIGURES,
        source: 'estimate',
        createdAt: new Date(NOW.getTime() - 1_000_000 + made * 1000),
        ...over,
      })
      .returning({ id: ingredient.id });
    return row.id;
  }

  async function page(id: string): Promise<string> {
    const [row] = await db
      .insert(product)
      .values({ shop: 'woolworths', shopProductId: id, name: id, pagePath: `/prod/${id}` })
      .returning({ id: product.id });
    return row.id;
  }

  const row = async (id: string) => (await db.select().from(ingredient).where(eq(ingredient.id, id)))[0];
  const state = async (id: string) => {
    const { fibreG, fibreCheckedAt } = await row(id);
    return [fibreG, fibreCheckedAt !== null];
  };
  const onUsda = (n: number) => ({ source: 'usda' as const, usdaFdcId: n });
  const onPage = async (id: string) => ({ source: 'product' as const, nutritionProductId: await page(id) });
  /** One food of a source, with whatever that source needs. */
  const oneOf = async (source: NutritionSource) =>
    add(`${source} food`, source === 'usda' ? onUsda(1) : source === 'product' ? await onPage('p1') : { source });
  const services = (over: Partial<FillServices> = {}): FillServices => ({
    ai: aiSaying(() => 0).ai,
    usda: usdaWith(() => 7.4).usda,
    shop: shopWith(() => 10.7).shop,
    ...over,
  });

  it.each<[NutritionSource, Says, Says, number | null]>([
    ['usda', 7.4, 5, 7.4],
    ['usda', null, 0, 0],
    ['usda', null, 3, null],
    ['usda', undefined, 0, 0],
    ['product', 10.7, 5, 10.7],
    ['product', null, 0, 0],
    ['product', null, 3, null],
    ['product', undefined, 0, 0],
    ['label', undefined, 0, 0],
    ['label', undefined, 3, null],
    ['estimate', undefined, 3, 3],
    ['estimate', undefined, 0, 0],
    ['estimate', undefined, null, null],
    ['estimate', undefined, 140, null],
  ])('%s food, source %s, AI %s: %s', async (source, own, says, want) => {
    const id = await oneOf(source);
    const before = await row(id);
    await fillFibre(db, { ai: aiSaying(() => says).ai, usda: usdaWith(() => own).usda, shop: shopWith(() => own).shop }, { now });
    expect(await row(id)).toEqual({ ...before, fibreG: want, fibreCheckedAt: NOW });
  });

  it('a food the AI leaves out of its answer is asked about again', async () => {
    const [answered, left] = [await add('Beans'), await add('Oats')];
    await fillFibre(db, services({ ai: aiSaying((name) => (name === 'Oats' ? undefined : 4)).ai }), { now });
    expect([await state(answered), await state(left)]).toEqual([[4, true], [null, false]]);
    const { ai, asked } = aiSaying(() => 10);
    await fillFibre(db, services({ ai }), { now });
    expect(asked[0].map((i) => i.name)).toEqual(['Oats']);
    expect(await state(left)).toEqual([10, true]);
  });

  it('asks once: a second run calls nothing', async () => {
    for (const source of ['usda', 'product', 'label', 'estimate'] as const) await oneOf(source);
    const { ai, asked } = aiSaying(() => 3);
    const { usda, gets } = usdaWith(() => null);
    const { shop, reads } = shopWith(() => null);
    await fillFibre(db, { ai, usda, shop }, { now });
    await fillFibre(db, { ai, usda, shop }, { now });
    expect([gets.length, reads.length, asked.length]).toEqual([1, 1, 1]);
    expect(asked[0]).toHaveLength(4);
    expect(asked[0].every((i) => i.candidates.length === 0)).toBe(true);
  });

  it('does not touch a food with a figure, or one the owner cleared', async () => {
    const known = await add('Known', { fibreG: 5 });
    const cleared = await add('Cleared', { source: 'label', fibreG: 5 });
    const label = { value: 100, unit: 'kcal' as const, proteinG: 5, carbsG: 10, fatG: 4, fibreG: null };
    await updateFood(db, userId, cleared, { name: 'Cleared', label, serving: { servingG: null, servingName: null } });
    const { ai, asked } = aiSaying(() => 0);
    await fillFibre(db, services({ ai }), { now });
    expect((await row(known)).fibreG).toBe(5);
    expect((await row(cleared)).fibreG).toBeNull();
    expect(asked).toEqual([]);
  });

  it('takes at most 30 USDA foods, 10 pages and one AI request of 20 foods', async () => {
    for (let i = 0; i < 31; i++) await add(`usda ${i}`, onUsda(i));
    for (let i = 0; i < 11; i++) await add(`pack ${i}`, await onPage(`p${i}`));
    for (let i = 0; i < 21; i++) await add(`label ${i}`, { source: 'label' });
    const { ai, asked } = aiSaying(() => 0);
    const { usda, gets } = usdaWith(() => 7.4);
    const { shop, reads } = shopWith(() => 10.7);
    await fillFibre(db, { ai, usda, shop }, { now });
    expect([gets.length, reads.length, asked.map((a) => a.length)]).toEqual([30, 10, [20]]);
    // Oldest first, so the newest of each is what is left.
    await fillFibre(db, { ai, usda, shop }, { now });
    expect([gets.slice(30), reads.slice(10), asked[1].map((i) => i.name)]).toEqual([[30], ['/prod/p10'], ['label 20']]);
  });

  it('reads one page for two foods on the same product, and saves it on the product', async () => {
    const link = await onPage('shared');
    const ids = [await add('Oats', link), await add('Rolled oats', link)];
    const { shop, reads } = shopWith(() => 10.7);
    await fillFibre(db, services({ shop }), { now });
    expect(reads).toEqual(['/prod/shared']);
    expect(await Promise.all(ids.map(state))).toEqual([[10.7, true], [10.7, true]]);
    expect((await db.select().from(product))[0]).toMatchObject({ fibreG: 10.7, kcal: null });
  });

  it('settles a food that was unlinked, or whose page is gone or disallowed, by the none rule', async () => {
    const ids = [
      await add('Unlinked', { source: 'product' }),
      await add('Gone', await onPage('gone')),
      await add('Disallowed', await onPage('robots')),
      await add('Good', await onPage('good')),
      await add('USDA without a number', { source: 'usda' }),
    ];
    const { shop } = shopWith((path) => {
      if (path.endsWith('gone')) throw new ShopUnavailableError('gone', { status: 404 });
      if (path.endsWith('robots')) throw new ShopBlockedError(path, 'robots');
      return 10.7;
    });
    await fillFibre(db, services({ shop }), { now });
    expect(await Promise.all(ids.map(state))).toEqual([[0, true], [0, true], [0, true], [10.7, true], [0, true]]);
  });

  it('a page that fails does not hold back the pages after it, but a block stops them', async () => {
    const ids = [await add('Broken', await onPage('broken')), await add('Good', await onPage('good'))];
    const failing = (err: Error) =>
      shopWith((path) => {
        if (path.endsWith('broken')) throw err;
        return 10.7;
      });
    const blocked = failing(new ShopBlockedError('/prod/broken', 'status 403'));
    await fillFibre(db, services({ shop: blocked.shop }), { now });
    expect(blocked.reads).toEqual(['/prod/broken']);

    await fillFibre(db, services({ shop: failing(new ShopUnavailableError()).shop }), { now });
    expect(await Promise.all(ids.map(state))).toEqual([[null, false], [10.7, true]]);
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('keeps an edit the owner makes while it runs', async () => {
    const typed = await add('Typed', onUsda(1));
    const moved = await add('Moved', onUsda(2));
    const { usda } = usdaWith(async (n) => {
      if (n === 1) await db.update(ingredient).set({ fibreG: 9 }).where(eq(ingredient.id, typed));
      else await db.update(ingredient).set({ source: 'label', usdaFdcId: null }).where(eq(ingredient.id, moved));
      return 7.4;
    });
    await fillFibre(db, services({ usda }), { now });
    expect(await state(typed)).toEqual([9, false]);
    expect(await state(moved)).toEqual([null, false]);
  });

  it.each(['usda', 'shop', 'ai'] as const)('%s failing leaves its foods for next time and the others filled', async (down) => {
    const ids = {
      usda: await add('From USDA', onUsda(1)),
      shop: await add('From a pack', await onPage('p1')),
      ai: await add('Plain chicken', { source: 'label' }),
    };
    const failing: FillServices = {
      ai: { ...createFakeMealAi(), resolve: async () => Promise.reject(new MealAiUnavailableError()) },
      usda: usdaWith(() => Promise.reject(new UsdaUnavailableError())).usda,
      shop: shopWith(() => Promise.reject(new ShopBlockedError('/prod/p1', 'http-403'))).shop,
    };
    await fillFibre(db, services({ [down]: failing[down] }), { now });
    const want = { usda: [7.4, true], shop: [10.7, true], ai: [0, true] };
    const all = async () => ({ usda: await state(ids.usda), shop: await state(ids.shop), ai: await state(ids.ai) });
    expect(await all()).toEqual({ ...want, [down]: [null, false] });
    await fillFibre(db, services(), { now });
    expect(await all()).toEqual(want);
  });

  it('no USDA key or no shop leaves those foods for next time', async () => {
    const ids = [await add('From USDA', onUsda(1)), await add('From a pack', await onPage('p1'))];
    const { ai, asked } = aiSaying(() => 0);
    await fillFibre(db, { ai, usda: null, shop: null }, { now });
    expect(await Promise.all(ids.map(state))).toEqual([[null, false], [null, false]]);
    expect(asked).toEqual([]);
  });

  it('stops waiting for slow lookups, still asks the AI, and writes nothing that arrives late', async () => {
    const slow = await add('Slow', onUsda(1));
    const guess = await add('Guess', { source: 'estimate' });
    let answer: (g: number) => void = () => {};
    const { usda } = usdaWith(() => new Promise<number>((resolve) => (answer = resolve)));
    const started = Date.now();
    await fillFibre(db, services({ usda, ai: aiSaying(() => 3).ai }), { now, lookupMs: 50 });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(await state(guess)).toEqual([3, true]);
    expect(await state(slow)).toEqual([null, false]);

    answer(7.4);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await state(slow)).toEqual([null, false]);

    await fillFibre(db, services(), { now });
    expect(await state(slow)).toEqual([7.4, true]);
  });
});
