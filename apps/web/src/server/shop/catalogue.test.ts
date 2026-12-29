import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, ingredientProduct, priceHistory, product, shopCategory } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { ShopBlockedError, ShopUnavailableError, type ShopClient } from '@/shops/woolworths/client';
import { createFakeShopClient } from '@/shops/woolworths/client-fake';
import type { ParsedProduct } from '@/shops/woolworths/parse';
import { createIngredient } from '../ingredients';
import { NotFoundError, ValidationError } from '../errors';
import { addOtherUser, setup } from '../test-helpers';
import {
  findCandidates,
  linkedProducts,
  linkProduct,
  productFromLink,
  setPreferredProduct,
  setProductPack,
  typePrice,
  unlinkProduct,
  upsertProducts,
  useProductNutrition,
} from './catalogue';
import { createFakeShopAi, type ShopAi } from './shop-ai';
import type { ShopServices } from './services';

const T0 = new Date('2026-12-16T08:00:00Z');
const hoursLater = (h: number) => new Date(T0.getTime() + h * 3_600_000);
const OATS_LINK =
  'https://www.woolworths.co.za/prod/Food/Pantry/Breakfast-Cereals-Bars/Porridge-Oats/Rolled-Oats-1-kg/_/A-6009101343263?x=1';

function counting(client: ShopClient): { client: ShopClient; calls: () => number } {
  let n = 0;
  return {
    calls: () => n,
    client: {
      getCategory: (p) => (n++, client.getCategory(p)),
      getProduct: (p) => (n++, client.getProduct(p)),
      getFoodCategories: () => (n++, client.getFoodCategories()),
      refreshRules: () => client.refreshRules(),
    },
  };
}

const parsed = (over: Partial<ParsedProduct> = {}): ParsedProduct => ({
  shopProductId: 'p1',
  name: 'Test Flour 1 kg',
  brand: 'Brand',
  pack: { amount: 1000, unit: 'g', soldByWeight: false },
  priceCents: 2000,
  perKgCents: null,
  wasPriceCents: null,
  onSpecial: false,
  pagePath: '/prod/Food/Test/_/A-p1',
  imageUrl: 'https://img.test/a.png',
  ...over,
});

describe('catalogue', () => {
  let db: Db;
  let userId: string;
  let services: ShopServices;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    services = { client: createFakeShopClient(), ai: createFakeShopAi() };
  });
  afterEach(closeTestDbs);

  const make = (name: string, source: 'estimate' | 'usda' = 'estimate', owner = userId, fibreG: number | null = null) =>
    createIngredient(db, owner, {
      name,
      state: 'na',
      kind: 'generic',
      per100g: { kcal: 100, proteinG: 1, carbsG: 1, fatG: 1, fibreG },
      source,
    });
  const history = (productId: string) => db.select().from(priceHistory).where(eq(priceHistory.productId, productId));

  it('upsert writes history only on change', async () => {
    const [id] = await upsertProducts(db, 'woolworths', [parsed()], null, T0);
    await upsertProducts(db, 'woolworths', [parsed()], null, hoursLater(1));
    expect(await history(id)).toHaveLength(1);
    await upsertProducts(db, 'woolworths', [parsed({ priceCents: 1800 })], null, hoursLater(2));
    expect(await history(id)).toHaveLength(2);
  });

  it('a product page price keeps the stored was-price, special and per-kg', async () => {
    const onSpecial = parsed({ priceCents: 2000, wasPriceCents: 2500, onSpecial: true, perKgCents: 2000 });
    const [id] = await upsertProducts(db, 'woolworths', [onSpecial], null, T0);
    expect(await history(id)).toHaveLength(1);
    // A product page shows the price only: same price, special unknown.
    const fromPage = parsed({ priceCents: 2000, wasPriceCents: null, onSpecial: false, perKgCents: null, detailsUnknown: true });
    await upsertProducts(db, 'woolworths', [fromPage], null, hoursLater(1));
    let [row] = await db.select().from(product).where(eq(product.id, id));
    expect(row).toMatchObject({ priceCents: 2000, wasPriceCents: 2500, onSpecial: true, perKgCents: 2000 });
    expect(row.checkedAt).toEqual(hoursLater(1));
    expect(await history(id)).toHaveLength(1);
    // A new price from a page writes history, carrying the stored special.
    await upsertProducts(db, 'woolworths', [{ ...fromPage, priceCents: 2100 }], null, hoursLater(2));
    [row] = await db.select().from(product).where(eq(product.id, id));
    expect(row).toMatchObject({ priceCents: 2100, wasPriceCents: 2500, onSpecial: true, perKgCents: 2000 });
    const rows = await history(id);
    expect(rows).toHaveLength(2);
    expect(rows.find((h) => h.priceCents === 2100)).toMatchObject({ wasPriceCents: 2500, onSpecial: true });
    // A category read that knows the special has ended does clear it.
    await upsertProducts(db, 'woolworths', [parsed({ priceCents: 2100 })], null, hoursLater(3));
    [row] = await db.select().from(product).where(eq(product.id, id));
    expect(row).toMatchObject({ wasPriceCents: null, onSpecial: false, perKgCents: null });
    expect(await history(id)).toHaveLength(3);
  });

  it('a refresh from the product page keeps the special a category read found', async () => {
    const oats = await make('rolled oats');
    const id = await oatProduct();
    await linkProduct(db, userId, services, oats.id, id, T0);
    await db.update(product).set({ wasPriceCents: 5999, onSpecial: true }).where(eq(product.id, id));
    await productFromLink(db, userId, services, OATS_LINK, hoursLater(1));
    const [row] = await db.select().from(product).where(eq(product.id, id));
    expect(row).toMatchObject({ priceCents: 4799, wasPriceCents: 5999, onSpecial: true });
  });

  it('upsert keeps stored fields when the new data has none', async () => {
    const [id] = await upsertProducts(db, 'woolworths', [parsed()], '/browse/food-south-africa/pantry/flour', T0);
    await upsertProducts(
      db,
      'woolworths',
      [parsed({ brand: null, imageUrl: null, pack: null, priceCents: null })],
      null,
      hoursLater(1),
    );
    const [row] = await db.select().from(product).where(eq(product.id, id));
    expect(row.brand).toBe('Brand');
    expect(row.imageUrl).toBe('https://img.test/a.png');
    expect(row.categoryPath).toBe('/browse/food-south-africa/pantry/flour');
    expect(row.packAmount).toBe(1000);
    expect(row.priceCents).toBe(2000);
    const [none] = await upsertProducts(db, 'woolworths', [parsed({ shopProductId: 'p2', priceCents: null })], null, T0);
    expect(await history(none)).toHaveLength(0);
  });

  it('finds oat candidates by word match and caches them', async () => {
    const oats = await make('rolled oats');
    const counted = counting(createFakeShopClient());
    const svc = { client: counted.client, ai: createFakeShopAi() };
    const first = await findCandidates(db, userId, svc, oats.id, T0);
    expect(first.unavailable).toBe(false);
    expect(first.products[0].name).toBe('Rolled Oats 1 kg');
    expect(first.products[0].aisle).toBe('Pantry');
    const after = counted.calls();
    await findCandidates(db, userId, svc, oats.id, hoursLater(2));
    expect(counted.calls()).toBe(after);
    await findCandidates(db, userId, svc, oats.id, hoursLater(25));
    expect(counted.calls()).toBeGreaterThan(after);
  });

  /** A shop whose categories hold the given product names, each at its own price. */
  const shopOf = (shelves: Record<string, [string, number][]>): ShopClient & { read: string[] } => {
    const read: string[] = [];
    return {
      ...createFakeShopClient(),
      read,
      getFoodCategories: async () => Object.keys(shelves).map((p) => `/browse/food-south-africa/${p}`),
      getCategory: async (path) => {
        const key = path.replace('/browse/food-south-africa/', '');
        read.push(key);
        const products = shelves[key].map(([name, priceCents]) => parsed({ shopProductId: name, name, priceCents }));
        return { products, total: products.length };
      },
    };
  };

  it('looks in fresh food before deli and snacks, closest category name first', async () => {
    const client = shopOf({
      'deli-entertaining/deli-meats/simply-add-cold-meats-chicken': [],
      'chocolates-sweets-snacks/biltong-droewors/chicken-venison-ostrich': [],
      'ready-meals/chicken': [],
      'meat-poultry-fish/poultry/roasts-whole-chickens': [['Whole Chicken 1 kg', 8000]],
      'meat-poultry-fish/poultry/chicken-portions-other': [
        ['Chicken Livers 250 g', 2000],
        ['Skinless Chicken Breast 450 g', 8399],
      ],
      'meat-poultry-fish/braai/chicken-chops': [['Chicken Chops 1 kg', 9000]],
    });
    const breast = await make('chicken breast');
    const { products } = await findCandidates(db, userId, { client, ai: createFakeShopAi() }, breast.id, T0);
    expect(client.read[0]).toBe('meat-poultry-fish/braai/chicken-chops');
    expect([...client.read].sort()).toEqual([
      'meat-poultry-fish/braai/chicken-chops',
      'meat-poultry-fish/poultry/chicken-portions-other',
      'meat-poultry-fish/poultry/roasts-whole-chickens',
    ]);
    expect(products[0].name).toBe('Skinless Chicken Breast 450 g');
  });

  it('puts the closest category first among equal names, and hides what shares no word', async () => {
    const client = shopOf({
      'pantry/jams-honey-spreads/nut-butters': [
        ['Peanut Butter 400 g', 4599],
        ['Honey 500 g', 3000],
      ],
      'milk-dairy-eggs/butter': [
        ['Salted Butter 500 g', 9999],
        ['Margarine 500 g', 2999],
      ],
    });
    const butter = await make('butter');
    const { products } = await findCandidates(db, userId, { client, ai: createFakeShopAi() }, butter.id, T0);
    expect(products.map((p) => p.name)).toEqual(['Salted Butter 500 g', 'Peanut Butter 400 g']);
  });

  it('puts the plainest product first, before its category or price', async () => {
    const client = shopOf({
      'meat-poultry-fish/braai/chicken': [['Tikka Marinated Chicken Breast Fillets Avg 750 g', 5000]],
      'meat-poultry-fish/poultry/chicken-portions-other': [
        ['Chicken Mini Breast Fillets Avg 450 g', 6975],
        ['Skinless Chicken Breast Avg 450 g', 8399],
      ],
    });
    const breast = await make('chicken breast');
    const { products } = await findCandidates(db, userId, { client, ai: createFakeShopAi() }, breast.id, T0);
    expect(products.map((p) => p.name)).toEqual([
      'Skinless Chicken Breast Avg 450 g',
      'Chicken Mini Breast Fillets Avg 450 g',
      'Tikka Marinated Chicken Breast Fillets Avg 750 g',
    ]);
  });

  it('falls back to the AI when no word matches', async () => {
    const porridge = await make('porridge');
    const ai: ShopAi = {
      pickCategories: async (_n, paths) => paths.filter((p) => p.includes('porridge-oats')),
      rawYield: async () => null,
    };
    const result = await findCandidates(db, userId, { client: createFakeShopClient(), ai }, porridge.id, T0);
    expect(result.products.map((p) => p.name)).toContain('Rolled Oats 1 kg');
  });

  it('never offers the category list sentinel as a candidate', async () => {
    const sitemap = await make('sitemap food');
    await db.insert(shopCategory).values([
      { shop: 'woolworths', path: 'sitemap:food', checkedAt: T0, results: null },
      { shop: 'woolworths', path: '/browse/food-south-africa/pantry/porridge-oats', checkedAt: null, results: null },
    ]);
    let offered: string[] = [];
    const ai: ShopAi = {
      pickCategories: async (_n, paths) => ((offered = paths), []),
      rawYield: async () => null,
    };
    await findCandidates(db, userId, { client: createFakeShopClient(), ai }, sitemap.id, T0);
    expect(offered).toEqual(['/browse/food-south-africa/pantry/porridge-oats']);
  });

  it('a block returns the cache marked unavailable', async () => {
    const oats = await make('rolled oats');
    await findCandidates(db, userId, services, oats.id, T0);
    const blocked = { client: createFakeShopClient({ blockAfter: 0 }), ai: createFakeShopAi() };
    const result = await findCandidates(db, userId, blocked, oats.id, hoursLater(30));
    expect(result.unavailable).toBe(true);
    expect(result.products[0].name).toBe('Rolled Oats 1 kg');
  });

  it('saves category paths unchecked and fills results when fetched', async () => {
    const oats = await make('rolled oats');
    await findCandidates(db, userId, services, oats.id, T0);
    const rows = await db.select().from(shopCategory);
    expect(rows.length).toBe(4);
    const filled = rows.filter((r) => r.results !== null);
    expect(filled.map((r) => r.path)).toEqual(['/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats']);
    expect(filled[0].checkedAt).not.toBeNull();
    expect(rows.find((r) => r.path.endsWith('promotions'))?.checkedAt).toBeNull();
  });

  it('does not find another owner ingredient', async () => {
    const other = await addOtherUser(db);
    const theirs = await make('rolled oats', 'estimate', other);
    await expect(findCandidates(db, userId, services, theirs.id, T0)).rejects.toBeInstanceOf(NotFoundError);
  });

  async function oatProduct(): Promise<string> {
    const view = await productFromLink(db, userId, services, OATS_LINK, T0);
    return view.id;
  }

  it('links, prefers and unlinks', async () => {
    const oats = await make('rolled oats', 'usda');
    const a = await oatProduct();
    const [b] = await upsertProducts(db, 'woolworths', [parsed()], null, T0);
    await linkProduct(db, userId, services, oats.id, a, T0);
    await linkProduct(db, userId, services, oats.id, b, T0);
    let list = (await linkedProducts(db, userId, [oats.id])).get(oats.id)!;
    expect(list.map((p) => [p.id, p.preferred])).toEqual([
      [a, true],
      [b, false],
    ]);
    await setPreferredProduct(db, userId, oats.id, b);
    list = (await linkedProducts(db, userId, [oats.id])).get(oats.id)!;
    expect(list[0].id).toBe(b);
    await unlinkProduct(db, userId, oats.id, b);
    list = (await linkedProducts(db, userId, [oats.id])).get(oats.id)!;
    expect(list.map((p) => [p.id, p.preferred])).toEqual([[a, true]]);
  });

  it('the first link takes label values over an estimate', async () => {
    const oats = await make('rolled oats');
    const a = await oatProduct();
    await linkProduct(db, userId, services, oats.id, a, T0);
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, oats.id));
    expect(row.kcal).toBeCloseTo(365.9, 1);
    expect(row.source).toBe('product');
    expect(row.nutritionProductId).toBe(a);
  });

  it('a usda ingredient keeps its values until the owner taps', async () => {
    const oats = await make('rolled oats', 'usda');
    const a = await oatProduct();
    await linkProduct(db, userId, services, oats.id, a, T0);
    let [row] = await db.select().from(ingredient).where(eq(ingredient.id, oats.id));
    expect(row.kcal).toBe(100);
    expect(row.source).toBe('usda');
    await useProductNutrition(db, userId, oats.id, a);
    [row] = await db.select().from(ingredient).where(eq(ingredient.id, oats.id));
    expect(row.kcal).toBeCloseTo(365.9, 1);
    expect(row.source).toBe('product');
  });

  /** A product whose page gave macros and no fibre, read at T0. */
  async function plain(): Promise<string> {
    const [id] = await upsertProducts(db, 'woolworths', [parsed()], null, T0);
    await db
      .update(product)
      .set({ kcal: 110, proteinG: 23, carbsG: 0, fatG: 2, nutritionCheckedAt: T0 })
      .where(eq(product.id, id));
    return id;
  }

  it.each([
    [0, 0],
    [3, null],
    [null, null],
  ])('an estimate at %s g linked to a page without fibre is %s', async (had, want) => {
    const chicken = await make('chicken', 'estimate', userId, had);
    await db.update(ingredient).set({ fibreCheckedAt: T0 }).where(eq(ingredient.id, chicken.id));
    await linkProduct(db, userId, services, chicken.id, await plain(), T0);
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, chicken.id));
    expect(row).toMatchObject({ source: 'product', kcal: 110, fibreG: want, fibreCheckedAt: null });
  });

  it.each([
    [0, 0],
    [3, null],
  ])('a USDA food at %s g given the figures of a page without fibre is %s', async (had, want) => {
    const chicken = await make('chicken', 'usda', userId, had);
    const id = await plain();
    await linkProduct(db, userId, services, chicken.id, id, T0);
    await db.update(ingredient).set({ fibreCheckedAt: T0 }).where(eq(ingredient.id, chicken.id));
    await useProductNutrition(db, userId, chicken.id, id);
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, chicken.id));
    expect(row).toMatchObject({ source: 'product', fibreG: want, fibreCheckedAt: null });
  });

  it('takes the page fibre on linking and on "use these figures"', async () => {
    const a = await oatProduct();
    expect((await db.select().from(product).where(eq(product.id, a)))[0].fibreG).toBe(10.7);
    const estimated = await make('rolled oats');
    const matched = await make('oats', 'usda');
    await linkProduct(db, userId, services, estimated.id, a, T0);
    await linkProduct(db, userId, services, matched.id, a, T0);
    await useProductNutrition(db, userId, matched.id, a);
    const rows = await db.select().from(ingredient);
    expect(rows.map((r) => [r.source, r.fibreG])).toEqual([
      ['product', 10.7],
      ['product', 10.7],
    ]);
  });

  it('unlinking keeps values and clears the pointer', async () => {
    const oats = await make('rolled oats');
    const a = await oatProduct();
    await linkProduct(db, userId, services, oats.id, a, T0);
    await unlinkProduct(db, userId, oats.id, a);
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, oats.id));
    expect(row.kcal).toBeCloseTo(365.9, 1);
    expect(row.nutritionProductId).toBeNull();
  });

  it('links without nutrition when the page read is blocked', async () => {
    const oats = await make('rolled oats');
    const [b] = await upsertProducts(db, 'woolworths', [parsed()], null, T0);
    const blocked = { client: createFakeShopClient({ blockAfter: 0 }), ai: createFakeShopAi() };
    await linkProduct(db, userId, blocked, oats.id, b, T0);
    expect(await db.select().from(ingredientProduct)).toHaveLength(1);
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, oats.id));
    expect(row.source).toBe('estimate');
    const [p] = await db.select().from(product).where(eq(product.id, b));
    expect(p.nutritionCheckedAt).toBeNull();
  });

  it('refuses another owner ingredient when linking', async () => {
    const other = await addOtherUser(db);
    const theirs = await make('rolled oats', 'estimate', other);
    const a = await oatProduct();
    await expect(linkProduct(db, userId, services, theirs.id, a, T0)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('a product from a pasted link', async () => {
    const view = await productFromLink(db, userId, services, OATS_LINK, T0);
    expect(view.name).toBe('Rolled Oats 1 kg');
    expect(view.priceCents).toBe(4799);
    expect(view.hasNutrition).toBe(true);
    const again = await productFromLink(db, userId, services, OATS_LINK, hoursLater(1));
    expect(again.id).toBe(view.id);
  });

  it('keeps a priceless row when the page has no product block', async () => {
    const view = await productFromLink(
      db,
      userId,
      services,
      'https://www.woolworths.co.za/prod/Food/Pantry/Milk-1-L/_/A-123',
      T0,
    );
    expect(view.priceCents).toBeNull();
    expect(view.pack).toEqual({ amount: 1000, unit: 'ml', soldByWeight: false });
  });

  it('rejects a link that is not a product page', async () => {
    await expect(productFromLink(db, userId, services, 'https://example.com/x', T0)).rejects.toMatchObject({
      fields: { link: 'Paste a link to a Woolworths product page.' },
    });
  });

  it('maps robots blocks and outages on a link to owner copy', async () => {
    const make1 = (err: Error): ShopServices => ({
      client: { ...createFakeShopClient(), getProduct: async () => { throw err; } },
      ai: createFakeShopAi(),
    });
    await expect(
      productFromLink(db, userId, make1(new ShopBlockedError('u', 'robots')), OATS_LINK, T0),
    ).rejects.toMatchObject({ fields: { link: 'Paste a link to a Woolworths product page.' } });
    await expect(
      productFromLink(db, userId, make1(new ShopBlockedError('u', 'status 429')), OATS_LINK, T0),
    ).rejects.toMatchObject({ fields: { link: "Woolworths isn't answering right now. You can type prices instead." } });
    await expect(productFromLink(db, userId, make1(new ShopUnavailableError()), OATS_LINK, T0)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('typed price is dated and sourced typed', async () => {
    const oats = await make('rolled oats');
    const a = await oatProduct();
    await linkProduct(db, userId, services, oats.id, a, T0);
    await typePrice(db, userId, a, 45.5, hoursLater(5));
    const [row] = await db.select().from(product).where(eq(product.id, a));
    expect(row.priceCents).toBe(4550);
    expect(row.priceSource).toBe('typed');
    expect(row.checkedAt).toEqual(hoursLater(5));
    expect((await history(a)).filter((h) => h.source === 'typed')).toHaveLength(1);
    for (const bad of [0, 10000.01, 1.234, Number.NaN]) {
      await expect(typePrice(db, userId, a, bad, T0)).rejects.toMatchObject({
        fields: { price: 'Enter a price from R0.01 to R10,000.' },
      });
    }
    await typePrice(db, userId, a, 10000, T0);
    await typePrice(db, userId, a, 0.01, T0);
  });

  it("another owner's product is not found", async () => {
    const other = await addOtherUser(db);
    const theirs = await make('rolled oats', 'estimate', other);
    const a = await oatProduct();
    await linkProduct(db, other, services, theirs.id, a, T0);
    await expect(typePrice(db, userId, a, 10, T0)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setProductPack(db, userId, a, { amount: 500, unit: 'g' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('sets a pack size and rejects out of range', async () => {
    const oats = await make('rolled oats');
    const [b] = await upsertProducts(db, 'woolworths', [parsed({ pack: null })], null, T0);
    await linkProduct(db, userId, services, oats.id, b, T0);
    await setProductPack(db, userId, b, { amount: 750, unit: 'g' });
    const [row] = await db.select().from(product).where(eq(product.id, b));
    expect([row.packAmount, row.packUnit]).toEqual([750, 'g']);
    for (const amount of [0, 0.5, 100001, Number.NaN]) {
      await expect(setProductPack(db, userId, b, { amount, unit: 'g' })).rejects.toMatchObject({
        fields: { amount: 'Enter a pack size from 1 to 100,000.' },
      });
    }
  });
});
