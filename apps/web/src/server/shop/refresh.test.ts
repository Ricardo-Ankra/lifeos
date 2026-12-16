import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, ingredientProduct, priceHistory, priceRun, product, shopCategory } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { ShopBlockedError, ShopUnavailableError, type ShopClient } from '@/shops/woolworths/client';
import { createFakeShopClient } from '@/shops/woolworths/client-fake';
import { setup } from '../test-helpers';
import { latestRuns, refreshPrices } from './refresh';

const T0 = new Date('2026-12-16T08:00:00Z');
const hoursAgo = (h: number) => new Date(T0.getTime() - h * 3_600_000);
const OATS = '/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats';
const EGGS = '/browse/food-south-africa/milk-dairy-eggs/eggs';
const OATS_ID = '6009101343263';
const JUNGLE_ID = '6001275000003';
const EGGS_ID = '6009226497117';

type Calls = { category: string[]; product: string[]; list: number; rules: number };

function counting(client: ShopClient): { client: ShopClient; calls: Calls } {
  const calls: Calls = { category: [], product: [], list: 0, rules: 0 };
  return {
    calls,
    client: {
      getCategory: (p) => (calls.category.push(p), client.getCategory(p)),
      getProduct: (p) => (calls.product.push(p), client.getProduct(p)),
      getFoodCategories: () => (calls.list++, client.getFoodCategories()),
      refreshRules: () => (calls.rules++, client.refreshRules()),
    },
  };
}

function stub(over: Partial<ShopClient>): ShopClient {
  return {
    getCategory: async () => ({ products: [], total: 0 }),
    getProduct: async () => {
      throw new Error('unexpected getProduct');
    },
    getFoodCategories: async () => [],
    refreshRules: () => undefined,
    ...over,
  };
}

describe('refreshPrices', () => {
  let db: Db;
  let userId: string;
  let ingredientId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    const [row] = await db
      .insert(ingredient)
      .values({
        userId,
        name: 'Oats',
        normName: 'oats-na',
        state: 'na',
        kind: 'generic',
        kcal: 100,
        proteinG: 1,
        carbsG: 1,
        fatG: 1,
        source: 'estimate',
      })
      .returning({ id: ingredient.id });
    ingredientId = row.id;
  });
  afterEach(closeTestDbs);

  async function linked(
    shopProductId: string,
    over: Partial<typeof product.$inferInsert> = {},
    ownerIngredient = ingredientId,
  ): Promise<string> {
    const [row] = await db
      .insert(product)
      .values({
        shop: 'woolworths',
        shopProductId,
        name: shopProductId,
        packAmount: 1000,
        packUnit: 'g',
        priceCents: 1000,
        priceSource: 'shop',
        checkedAt: hoursAgo(30),
        categoryPath: OATS,
        pagePath: `/prod/Food/Thing/_/A-${shopProductId}`,
        ...over,
      })
      .returning({ id: product.id });
    await db.insert(ingredientProduct).values({ userId, ingredientId: ownerIngredient, productId: row.id });
    return row.id;
  }

  const byId = async (id: string) => (await db.select().from(product).where(eq(product.id, id)))[0];
  const runs = () => db.select().from(priceRun);
  const run = (client: ShopClient, over: Partial<Parameters<typeof refreshPrices>[2]> = {}) =>
    refreshPrices(db, client, { now: () => T0, budgetMs: 240_000, kind: 'daily', ...over });

  it('prices linked products once per category', async () => {
    const a = await linked(OATS_ID);
    const b = await linked(JUNGLE_ID);
    const c = await linked(EGGS_ID, { categoryPath: EGGS });
    const { client, calls } = counting(createFakeShopClient());
    const result = await run(client);
    expect(result).toMatchObject({ outcome: 'ok', notFound: 0 });
    expect(result.priced).toBeGreaterThanOrEqual(3);
    expect(calls.category.sort()).toEqual([EGGS, OATS]);
    expect(calls.product).toEqual([]);
    for (const id of [a, b, c]) {
      const row = await byId(id);
      expect(row.checkedAt?.getTime()).toBe(T0.getTime());
      expect(row.priceCents).not.toBe(1000);
    }
    expect(await db.select().from(priceHistory)).toHaveLength(result.priced);
    const [saved] = await runs();
    expect(saved).toMatchObject({ id: result.runId, outcome: 'ok', kind: 'daily', priced: result.priced, notFound: 0 });
    expect(saved.finishedAt).not.toBeNull();
  });

  it('skips products checked in the last 20 hours', async () => {
    const fresh = await linked(OATS_ID, { checkedAt: hoursAgo(5), priceCents: 1000 });
    const { client, calls } = counting(createFakeShopClient());
    const result = await run(client);
    expect(result).toMatchObject({ outcome: 'ok', priced: 0, notFound: 0 });
    expect(calls.category).toEqual([]);
    expect(calls.product).toEqual([]);
    expect((await byId(fresh)).priceCents).toBe(1000);
  });

  it('prices a product checked 21 hours ago and one never checked', async () => {
    const old = await linked(OATS_ID, { checkedAt: hoursAgo(21) });
    const never = await linked(JUNGLE_ID, { checkedAt: null, priceCents: null, priceSource: null });
    const result = await run(createFakeShopClient());
    expect(result.priced).toBeGreaterThanOrEqual(2);
    expect((await byId(old)).checkedAt?.getTime()).toBe(T0.getTime());
    expect((await byId(never)).priceCents).not.toBeNull();
  });

  it('ignores products nobody has linked', async () => {
    await db.insert(product).values({
      shop: 'woolworths',
      shopProductId: OATS_ID,
      name: 'x',
      checkedAt: hoursAgo(30),
      categoryPath: OATS,
      pagePath: '/prod/x',
      priceCents: 1000,
    });
    const { client, calls } = counting(createFakeShopClient());
    expect(await run(client)).toMatchObject({ priced: 0 });
    expect(calls.category).toEqual([]);
  });

  it('marks products it cannot find', async () => {
    const ghost = await linked('999', { pagePath: '/prod/Food/Pantry/Ghost/_/A-999' });
    const gone = await linked('998', {
      pagePath: '/prod/Food/Pantry/Gone/_/A-998',
      notSeenSince: hoursAgo(100),
    });
    const seen = await linked(OATS_ID);
    const result = await run(createFakeShopClient());
    expect(result).toMatchObject({ outcome: 'ok', notFound: 2 });
    expect(result.priced).toBeGreaterThan(0);
    expect((await byId(ghost)).notSeenSince?.getTime()).toBe(T0.getTime());
    expect((await byId(gone)).notSeenSince?.getTime()).toBe(hoursAgo(100).getTime());
    expect((await byId(seen)).notSeenSince).toBeNull();
  });

  it('prices a product missing from its category from its own page', async () => {
    const id = await linked(OATS_ID, { categoryPath: '/browse/food-south-africa/pantry/other', priceCents: 1 });
    const { client, calls } = counting(createFakeShopClient());
    const result = await run(client);
    expect(result).toMatchObject({ priced: 1, notFound: 0 });
    expect(calls.product).toHaveLength(1);
    expect((await byId(id)).priceCents).toBe(4799);
  });

  it('a block stops the run and keeps prices', async () => {
    const oats = await linked(OATS_ID, { checkedAt: hoursAgo(40) });
    const eggs = await linked(EGGS_ID, { categoryPath: EGGS, checkedAt: hoursAgo(30) });
    const { client, calls } = counting(createFakeShopClient({ blockAfter: 1 }));
    const result = await run(client);
    expect(calls.category.length + calls.product.length + calls.list).toBe(2);
    expect(result.outcome).toBe('blocked');
    expect((await byId(eggs)).priceCents).toBe(1000);
    expect(result.priced).toBeGreaterThan(0);
    expect((await byId(oats)).checkedAt?.getTime()).toBe(T0.getTime());
    expect((await byId(eggs)).checkedAt?.getTime()).toBe(hoursAgo(30).getTime());
    const [saved] = await runs();
    expect(saved.outcome).toBe('blocked');
    expect(saved.message).toContain('status 429');
    expect(saved.finishedAt).not.toBeNull();
  });

  it('a page without state counts as a block', async () => {
    const id = await linked(OATS_ID);
    const url = 'https://www.woolworths.co.za/browse/food-south-africa/pantry/x';
    const result = await run(
      stub({
        getCategory: async () => {
          throw new ShopBlockedError(url, 'no state');
        },
      }),
    );
    expect(result).toMatchObject({ outcome: 'blocked', priced: 0, notFound: 0 });
    expect((await runs())[0].message).toContain('no state');
    expect((await runs())[0].message).toContain(url);
    expect((await byId(id)).checkedAt?.getTime()).toBe(hoursAgo(30).getTime());
  });

  it('skips what robots disallows and carries on', async () => {
    const blocked = await linked(OATS_ID, { categoryPath: '/browse/food-south-africa/pantry/x-400', priceCents: 1 });
    const fine = await linked(JUNGLE_ID);
    const fake = createFakeShopClient();
    const result = await run(
      stub({
        getCategory: async (path) => {
          if (path.includes('400')) throw new ShopBlockedError(path, 'robots');
          return fake.getCategory(path);
        },
        getProduct: (path) => fake.getProduct(path),
      }),
    );
    expect(result).toMatchObject({ outcome: 'ok', notFound: 0 });
    expect(result.priced).toBeGreaterThan(0);
    expect((await byId(blocked)).priceCents).toBe(4799);
    expect((await byId(blocked)).checkedAt?.getTime()).toBe(T0.getTime());
    expect((await byId(blocked)).notSeenSince).toBeNull();
    expect((await byId(fine)).checkedAt?.getTime()).toBe(T0.getTime());
  });

  it('reads robots.txt again at the start of each run', async () => {
    await linked(OATS_ID);
    const { client, calls } = counting(createFakeShopClient());
    const order: string[] = [];
    const watched: ShopClient = {
      ...client,
      refreshRules: () => (order.push('rules'), client.refreshRules()),
      getCategory: (p) => (order.push('category'), client.getCategory(p)),
    };
    await run(watched);
    expect(calls.rules).toBe(1);
    expect(order[0]).toBe('rules');
    await run(watched, { now: () => new Date(T0.getTime() + 86_400_000) });
    expect(calls.rules).toBe(2);
  });

  it('ends as blocked when robots refuses every page it tried', async () => {
    const a = await linked(OATS_ID);
    const b = await linked(EGGS_ID, { categoryPath: null });
    const { client, calls } = counting(
      stub({
        getCategory: async (path) => {
          throw new ShopBlockedError(path, 'robots');
        },
        getProduct: async (path) => {
          throw new ShopBlockedError(path, 'robots');
        },
      }),
    );
    const result = await run(client);
    expect(calls.category).toHaveLength(1);
    expect(calls.product).toHaveLength(2);
    expect(result).toMatchObject({ outcome: 'blocked', priced: 0, notFound: 0 });
    const [saved] = await runs();
    expect(saved).toMatchObject({ outcome: 'blocked', message: 'robots.txt now disallows the pages prices come from.' });
    expect(saved.finishedAt).not.toBeNull();
    expect((await latestRuns(db)).lastOk).toBeNull();
    expect((await byId(a)).checkedAt?.getTime()).toBe(hoursAgo(30).getTime());
    expect((await byId(b)).notSeenSince).toBeNull();
  });

  it('a product robots refuses does not stop or fail a run that priced others', async () => {
    await linked(OATS_ID);
    const refused = await linked('400', { categoryPath: null, pagePath: '/prod/Food/Thing/_/A-400' });
    const fake = createFakeShopClient();
    const result = await run(
      stub({
        getCategory: (path) => fake.getCategory(path),
        getProduct: async (path) => {
          throw new ShopBlockedError(path, 'robots');
        },
      }),
    );
    expect(result.outcome).toBe('ok');
    expect(result.priced).toBeGreaterThan(0);
    expect((await runs())[0]).toMatchObject({ outcome: 'ok', message: null });
    expect((await byId(refused)).checkedAt?.getTime()).toBe(hoursAgo(30).getTime());
  });

  it('reprices a typed price at the next refresh, however recently it was typed', async () => {
    const typed = await linked(OATS_ID, { priceSource: 'typed', priceCents: 5, checkedAt: hoursAgo(1) });
    const { client, calls } = counting(createFakeShopClient());
    const result = await run(client);
    expect(calls.category).toEqual([OATS]);
    expect(result.priced).toBeGreaterThan(0);
    const row = await byId(typed);
    expect(row).toMatchObject({ priceSource: 'shop', priceCents: 4799 });
    expect(row.checkedAt?.getTime()).toBe(T0.getTime());
  });

  it('treats a 404 or 410 product page as not found and any other status as an error', async () => {
    const a = await linked('1', { categoryPath: null, checkedAt: hoursAgo(50) });
    const b = await linked('2', { categoryPath: null, checkedAt: hoursAgo(40) });
    const c = await linked('3', { categoryPath: null, checkedAt: hoursAgo(30) });
    const statuses = [404, 410, 500];
    let n = 0;
    const result = await run(
      stub({
        getProduct: async () => {
          throw new ShopUnavailableError('no', { status: statuses[n++] });
        },
      }),
    );
    expect(result).toMatchObject({ outcome: 'error', priced: 0, notFound: 2 });
    expect((await byId(a)).notSeenSince).not.toBeNull();
    expect((await byId(b)).notSeenSince).not.toBeNull();
    expect((await byId(c)).notSeenSince).toBeNull();
    const [saved] = await runs();
    // The shop errors' own messages hold only statuses and URLs, so they are kept.
    expect(saved.message).toBe('no');
    expect(saved.finishedAt).not.toBeNull();
  });

  it('an unexpected error ends the run as an error with no owner text', async () => {
    await linked(OATS_ID);
    const result = await run(
      stub({
        getCategory: async () => {
          throw new TypeError('secret detail');
        },
      }),
    );
    expect(result.outcome).toBe('error');
    const [saved] = await runs();
    expect(saved.message).toBe('TypeError');
    expect(saved.finishedAt).not.toBeNull();
  });

  it('tries products not yet marked not seen before those that are', async () => {
    await linked('dead', { categoryPath: null, checkedAt: hoursAgo(90), notSeenSince: hoursAgo(80) });
    await linked('live', { categoryPath: null, checkedAt: hoursAgo(30) });
    await linked('never', { categoryPath: null, checkedAt: null, priceCents: null, priceSource: null });
    const order: string[] = [];
    await run(
      stub({
        getProduct: async (path) => {
          order.push(/A-(\w+)$/.exec(path)![1]);
          return { shopProductId: 'x', name: 'x', per100g: null, product: null };
        },
      }),
    );
    expect(order).toEqual(['never', 'live', 'dead']);
  });

  it('stops at the time budget', async () => {
    let t = T0.getTime();
    for (let i = 0; i < 6; i++) await linked(`p${i}`, { categoryPath: null, checkedAt: hoursAgo(50 - i) });
    let requests = 0;
    const result = await refreshPrices(
      db,
      stub({
        getProduct: async () => {
          requests += 1;
          t += 100_000;
          return { shopProductId: 'x', name: 'x', per100g: null, product: null };
        },
      }),
      { now: () => new Date(t), budgetMs: 240_000, kind: 'daily' },
    );
    expect(requests).toBe(3);
    expect(result).toMatchObject({ outcome: 'ok', notFound: 3 });
    const [saved] = await runs();
    expect(saved.finishedAt).not.toBeNull();
  });

  it('overlapping runs price each product once', async () => {
    await linked(OATS_ID);
    await linked(JUNGLE_ID);
    const client = createFakeShopClient();
    const results = await Promise.all([run(client), run(client)]);
    expect(results.map((r) => r.outcome).sort()).toEqual(['ok', 'skipped']);
    const priced = results.reduce((sum, r) => sum + r.priced, 0);
    expect(priced).toBeGreaterThan(0);
    expect(await runs()).toHaveLength(1);
    expect(await db.select().from(priceHistory)).toHaveLength(priced);
  });

  it('skips while a recent run is running but not once it is 10 minutes old', async () => {
    await db.insert(priceRun).values({ shop: 'woolworths', kind: 'daily', startedAt: new Date(T0.getTime() - 9 * 60_000) });
    expect((await run(createFakeShopClient())).outcome).toBe('skipped');
    expect(await runs()).toHaveLength(1);
    await db.update(priceRun).set({ startedAt: new Date(T0.getTime() - 11 * 60_000) });
    expect((await run(createFakeShopClient())).outcome).toBe('ok');
    expect(await runs()).toHaveLength(2);
  });

  it('refreshes the category list weekly', async () => {
    const { client, calls } = counting(createFakeShopClient());
    await run(client);
    expect(calls.list).toBe(1);
    const sentinel = () => db.select().from(shopCategory).where(eq(shopCategory.path, 'sitemap:food'));
    expect((await sentinel())[0].checkedAt?.getTime()).toBe(T0.getTime());
    expect((await sentinel())[0].results).toBeNull();
    expect(await db.select().from(shopCategory)).toHaveLength(5);

    await run(client, { now: () => new Date(T0.getTime() + 6 * 86_400_000) });
    expect(calls.list).toBe(1);

    const later = new Date(T0.getTime() + 8 * 86_400_000);
    await run(client, { now: () => later });
    expect(calls.list).toBe(2);
    expect((await sentinel())[0].checkedAt?.getTime()).toBe(later.getTime());
  });

  it('keeps a category already checked when the list is refreshed', async () => {
    const checkedAt = hoursAgo(2);
    await db.insert(shopCategory).values({ shop: 'woolworths', path: '/browse/food-south-africa/promotions', checkedAt, results: [{ a: 1 }] });
    await run(createFakeShopClient());
    const [row] = await db.select().from(shopCategory).where(eq(shopCategory.path, '/browse/food-south-africa/promotions'));
    expect(row.checkedAt?.getTime()).toBe(checkedAt.getTime());
    expect(row.results).toEqual([{ a: 1 }]);
  });

  it('latestRuns ignores runs that have not finished', async () => {
    expect(await latestRuns(db)).toEqual({ lastOk: null, last: null });
    await db.insert(priceRun).values([
      { shop: 'woolworths', kind: 'daily', outcome: 'ok', finishedAt: hoursAgo(30), priced: 4, notFound: 1 },
      { shop: 'woolworths', kind: 'manual', outcome: 'blocked', finishedAt: hoursAgo(2), message: 'x' },
      { shop: 'woolworths', kind: 'daily', outcome: 'ok', finishedAt: null },
      { shop: 'woolworths', kind: 'daily', outcome: 'running', finishedAt: null },
    ]);
    const latest = await latestRuns(db);
    expect(latest.lastOk?.getTime()).toBe(hoursAgo(30).getTime());
    expect(latest.last).toMatchObject({ kind: 'manual', outcome: 'blocked', message: 'x', priced: 0, notFound: 0 });
    expect(latest.last?.finishedAt.getTime()).toBe(hoursAgo(2).getTime());
  });
});
