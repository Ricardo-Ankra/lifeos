import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, ingredientProduct, priceHistory, product, shopCategory, type Shop } from '@/db/schema';
import { foodWords, sharedWords } from '@/domain/food-words';
import { normaliseProductLink, ShopBlockedError, ShopUnavailableError } from '@/shops/woolworths/client';
import { aisleOf, parsePackSize, type PackSize, type ParsedProduct } from '@/shops/woolworths/parse';
import { NotFoundError, ValidationError } from '../errors';
import { checkId } from '../schemas';
import type { ShopServices } from './services';

export type ProductView = {
  id: string;
  name: string;
  brand: string | null;
  pack: PackSize | null;
  priceCents: number | null;
  wasPriceCents: number | null;
  onSpecial: boolean;
  checkedAt: Date | null;
  priceSource: 'shop' | 'typed' | null;
  notSeenSince: Date | null;
  aisle: string;
  hasNutrition: boolean;
};

type ProductRow = typeof product.$inferSelect;

const SHOP: Shop = 'woolworths';
const HOUR_MS = 3_600_000;
const CATEGORY_CACHE_MS = 24 * HOUR_MS;
const NUTRITION_MAX_AGE_MS = 30 * 24 * HOUR_MS;
const MAX_CATEGORIES = 3;
/** Aisles of made-up food, searched for an ingredient only after the rest. */
const PREPARED_AISLES = new Set(['Ready meals', 'Deli', 'Drinks', 'Snacks and sweets']);
const PRICE_MESSAGE = 'Enter a price from R0.01 to R10,000.';
const PACK_MESSAGE = 'Enter a pack size from 1 to 100,000.';
const LINK_MESSAGE = 'Paste a link to a Woolworths product page.';
const UNAVAILABLE_MESSAGE = "Woolworths isn't answering right now. You can type prices instead.";

function toView(row: ProductRow): ProductView {
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    pack:
      row.packAmount !== null && row.packUnit !== null
        ? { amount: row.packAmount, unit: row.packUnit, soldByWeight: row.soldByWeight }
        : null,
    priceCents: row.priceCents,
    wasPriceCents: row.wasPriceCents,
    onSpecial: row.onSpecial,
    checkedAt: row.checkedAt,
    priceSource: row.priceSource,
    notSeenSince: row.notSeenSince,
    aisle: aisleOf(row.categoryPath),
    hasNutrition: row.kcal !== null,
  };
}

function isShopFailure(err: unknown): boolean {
  return err instanceof ShopBlockedError || err instanceof ShopUnavailableError;
}

/** How many words a product name has, without "Avg", which only marks a pack sold by weight. */
function nameLength(name: string): number {
  return foodWords(name.replace(/\bavg\b/i, '')).size;
}

function categoryName(path: string): string {
  return (path.split('/').filter(Boolean).pop() ?? '').replace(/-/g, ' ');
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Writer = Db | Tx;

async function ownedIngredient(db: Writer, userId: string, ingredientId: string) {
  checkId(ingredientId, 'Ingredient');
  const [row] = await db
    .select()
    .from(ingredient)
    .where(and(eq(ingredient.id, ingredientId), eq(ingredient.userId, userId)));
  if (!row) throw new NotFoundError('Ingredient');
  return row;
}

async function requireProduct(db: Writer, productId: string): Promise<ProductRow> {
  checkId(productId, 'Product');
  const [row] = await db.select().from(product).where(eq(product.id, productId));
  if (!row) throw new NotFoundError('Product');
  return row;
}

async function requireLink(db: Writer, userId: string, productId: string, ingredientId?: string): Promise<void> {
  checkId(productId, 'Product');
  const [row] = await db
    .select({ productId: ingredientProduct.productId })
    .from(ingredientProduct)
    .where(
      and(
        eq(ingredientProduct.userId, userId),
        eq(ingredientProduct.productId, productId),
        ingredientId ? eq(ingredientProduct.ingredientId, ingredientId) : undefined,
      ),
    )
    .limit(1);
  if (!row) throw new NotFoundError('Product');
}

/**
 * Inserts or updates products by (shop, shopProductId) and returns their ids in input order.
 * A new or changed price, was-price or special writes one history row. A null category, brand or
 * image never replaces a stored one, a pack only replaces the stored one when parsed, and a
 * product with no price keeps its stored price. A product whose `detailsUnknown` is set (from a
 * product page) keeps the stored was-price, special and per-kg, and only its price can change.
 */
export async function upsertProducts(
  db: Db,
  shop: Shop,
  products: ParsedProduct[],
  categoryPath: string | null,
  now: Date,
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const ids: string[] = [];
    for (const p of products) {
      const [existing] = await tx
        .select()
        .from(product)
        .where(and(eq(product.shop, shop), eq(product.shopProductId, p.shopProductId)));
      const hasPrice = p.priceCents !== null;
      if (!existing) {
        const [created] = await tx
          .insert(product)
          .values({
            shop,
            shopProductId: p.shopProductId,
            name: p.name,
            brand: p.brand,
            packAmount: p.pack?.amount ?? null,
            packUnit: p.pack?.unit ?? null,
            soldByWeight: p.pack?.soldByWeight ?? false,
            priceCents: p.priceCents,
            perKgCents: p.perKgCents,
            wasPriceCents: p.wasPriceCents,
            onSpecial: p.onSpecial,
            priceSource: hasPrice ? 'shop' : null,
            checkedAt: hasPrice ? now : null,
            categoryPath,
            pagePath: p.pagePath,
            imageUrl: p.imageUrl,
          })
          .returning({ id: product.id });
        if (hasPrice) {
          await tx.insert(priceHistory).values({
            productId: created.id,
            priceCents: p.priceCents!,
            wasPriceCents: p.wasPriceCents,
            onSpecial: p.onSpecial,
            source: 'shop',
            checkedAt: now,
          });
        }
        ids.push(created.id);
        continue;
      }
      const details = p.detailsUnknown
        ? { perKgCents: existing.perKgCents, wasPriceCents: existing.wasPriceCents, onSpecial: existing.onSpecial }
        : { perKgCents: p.perKgCents, wasPriceCents: p.wasPriceCents, onSpecial: p.onSpecial };
      const changed =
        hasPrice &&
        (existing.priceCents !== p.priceCents ||
          existing.wasPriceCents !== details.wasPriceCents ||
          existing.onSpecial !== details.onSpecial);
      await tx
        .update(product)
        .set({
          name: p.name,
          brand: p.brand ?? existing.brand,
          categoryPath: categoryPath ?? existing.categoryPath,
          imageUrl: p.imageUrl ?? existing.imageUrl,
          pagePath: p.pagePath,
          ...(p.pack
            ? { packAmount: p.pack.amount, packUnit: p.pack.unit, soldByWeight: p.pack.soldByWeight }
            : {}),
          ...(hasPrice
            ? {
                priceCents: p.priceCents,
                ...details,
                priceSource: 'shop' as const,
                checkedAt: now,
              }
            : {}),
          notSeenSince: null,
          updatedAt: now,
        })
        .where(eq(product.id, existing.id));
      if (changed) {
        await tx.insert(priceHistory).values({
          productId: existing.id,
          priceCents: p.priceCents!,
          wasPriceCents: details.wasPriceCents,
          onSpecial: details.onSpecial,
          source: 'shop',
          checkedAt: now,
        });
      }
      ids.push(existing.id);
    }
    return ids;
  });
}

/** Saves the shop's food category paths as unchecked rows. */
async function saveCategoryPaths(db: Db, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await db
    .insert(shopCategory)
    .values(paths.map((path) => ({ shop: SHOP, path, checkedAt: null, results: null })))
    .onConflictDoNothing();
}

async function productsByShopIds(db: Db, shopProductIds: string[]): Promise<ProductRow[]> {
  if (shopProductIds.length === 0) return [];
  return db
    .select()
    .from(product)
    .where(and(eq(product.shop, SHOP), inArray(product.shopProductId, shopProductIds)));
}

/**
 * Products that could be bought for an ingredient. Uses `services.client` for every fetch in the
 * call. A block or an unreachable shop returns whatever the cache holds with `unavailable: true`.
 */
export async function findCandidates(
  db: Db,
  userId: string,
  services: ShopServices,
  ingredientId: string,
  now: Date,
): Promise<{ products: ProductView[]; unavailable: boolean }> {
  const ing = await ownedIngredient(db, userId, ingredientId);
  let unavailable = false;

  let rows = await db.select().from(shopCategory).where(eq(shopCategory.shop, SHOP));
  if (rows.length === 0) {
    try {
      await saveCategoryPaths(db, await services.client.getFoodCategories());
      rows = await db.select().from(shopCategory).where(eq(shopCategory.shop, SHOP));
    } catch (err) {
      if (!isShopFailure(err)) throw err;
      unavailable = true;
    }
  }

  const candidates = rows.filter((r) => aisleOf(r.path) !== 'Other');
  const wanted = foodWords(ing.name);
  const matched = candidates
    .map((r) => ({
      row: r,
      score: sharedWords(wanted, categoryName(r.path)),
      prepared: Number(PREPARED_AISLES.has(aisleOf(r.path))),
      size: foodWords(categoryName(r.path)).size,
    }))
    .filter((m) => m.score > 0)
    // Most shared words, then fresh and pantry food, then the name with the fewest other words.
    .sort((a, b) => b.score - a.score || a.prepared - b.prepared || a.size - b.size)
    .slice(0, MAX_CATEGORIES)
    .map((m) => m.row);

  let chosen = matched;
  if (chosen.length === 0 && candidates.length > 0) {
    const paths = await services.ai.pickCategories(
      ing.name,
      candidates.map((r) => r.path),
    );
    const known = new Set(candidates.map((r) => r.path));
    const picked = paths.filter((p, i) => known.has(p) && paths.indexOf(p) === i).slice(0, MAX_CATEGORIES);
    chosen = candidates.filter((r) => picked.includes(r.path));
    chosen.sort((a, b) => picked.indexOf(a.path) - picked.indexOf(b.path));
  }

  // Each product with the place of the best category it was found in.
  const shopIds = new Map<string, number>();
  for (const [place, row] of chosen.entries()) {
    let results = Array.isArray(row.results) ? (row.results as ParsedProduct[]) : null;
    const fresh = row.checkedAt !== null && results !== null && now.getTime() - row.checkedAt.getTime() < CATEGORY_CACHE_MS;
    if (!fresh && !unavailable) {
      try {
        const fetched = await services.client.getCategory(row.path);
        await upsertProducts(db, SHOP, fetched.products, row.path, now);
        await db
          .update(shopCategory)
          .set({ results: fetched.products, checkedAt: now })
          .where(and(eq(shopCategory.shop, SHOP), eq(shopCategory.path, row.path)));
        results = fetched.products;
      } catch (err) {
        if (!isShopFailure(err)) throw err;
        unavailable = true;
      }
    }
    for (const p of results ?? []) if (!shopIds.has(p.shopProductId)) shopIds.set(p.shopProductId, place);
  }

  const found = await productsByShopIds(db, [...shopIds.keys()]);
  const ranked = found
    .map((row) => {
      const score = sharedWords(wanted, row.name);
      return { row, score, extra: nameLength(row.name) - score, place: shopIds.get(row.shopProductId) ?? 0 };
    })
    // Most shared words, then the plainest name ("Basmati Rice" before "Savoury Basmati Rice Mix"),
    // then the best category, then the lowest price.
    .sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      if (a.extra !== b.extra) return a.extra - b.extra;
      if (a.place !== b.place) return a.place - b.place;
      if (a.row.priceCents === null || b.row.priceCents === null) {
        return a.row.priceCents === b.row.priceCents ? 0 : a.row.priceCents === null ? 1 : -1;
      }
      return a.row.priceCents - b.row.priceCents;
    });
  // The AI picks categories by meaning ("brinjal" for aubergine), so their products may share no word.
  const related = matched.length > 0 ? ranked.filter((r) => r.score > 0) : ranked;
  return { products: (related.length > 0 ? related : ranked).map((r) => toView(r.row)), unavailable };
}

/** Adds the product behind a pasted Woolworths link to the catalogue and returns it. */
export async function productFromLink(
  db: Db,
  userId: string,
  services: ShopServices,
  link: string,
  now: Date,
): Promise<ProductView> {
  void userId;
  const path = normaliseProductLink(link);
  if (!path) throw new ValidationError({ link: LINK_MESSAGE });
  let page: Awaited<ReturnType<ShopServices['client']['getProduct']>>;
  try {
    page = await services.client.getProduct(path);
  } catch (err) {
    if (err instanceof ShopBlockedError && err.reason === 'robots') throw new ValidationError({ link: LINK_MESSAGE });
    if (isShopFailure(err)) throw new ValidationError({ link: UNAVAILABLE_MESSAGE });
    throw err;
  }
  const parsed: ParsedProduct = page.product ?? {
    shopProductId: page.shopProductId,
    name: page.name,
    brand: null,
    pack: parsePackSize(page.name),
    priceCents: null,
    perKgCents: null,
    wasPriceCents: null,
    onSpecial: false,
    pagePath: path,
    imageUrl: null,
  };
  const [id] = await upsertProducts(db, SHOP, [parsed], null, now);
  await db
    .update(product)
    .set({
      ...(page.per100g ? page.per100g : {}),
      nutritionCheckedAt: now,
    })
    .where(eq(product.id, id));
  return toView(await requireProduct(db, id));
}

/**
 * The fibre a food takes with a product's other figures. Pages leave fibre out for food that has
 * none, so a food known to have none keeps its 0. Any other figure belonged to the old source.
 */
function productFibre(fibreG: number | null) {
  return {
    fibreG: fibreG ?? sql<number | null>`case when ${ingredient.fibreG} = 0 then 0::double precision end`,
    fibreCheckedAt: null,
  };
}

/**
 * Links a product to an ingredient. The first link becomes preferred. Nutrition is read from the
 * product page when never read or older than 30 days; a failed read leaves the link in place.
 */
export async function linkProduct(
  db: Db,
  userId: string,
  services: ShopServices,
  ingredientId: string,
  productId: string,
  now: Date,
): Promise<void> {
  await ownedIngredient(db, userId, ingredientId);
  let prod = await requireProduct(db, productId);

  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ productId: ingredientProduct.productId })
      .from(ingredientProduct)
      .where(and(eq(ingredientProduct.userId, userId), eq(ingredientProduct.ingredientId, ingredientId)));
    if (existing.some((e) => e.productId === productId)) return;
    await tx
      .insert(ingredientProduct)
      .values({ userId, ingredientId, productId, preferred: existing.length === 0 })
      .onConflictDoNothing();
  });

  const stale = prod.nutritionCheckedAt === null || now.getTime() - prod.nutritionCheckedAt.getTime() > NUTRITION_MAX_AGE_MS;
  if (stale) {
    try {
      const page = await services.client.getProduct(prod.pagePath);
      await db
        .update(product)
        .set({ ...(page.per100g ? page.per100g : {}), nutritionCheckedAt: now })
        .where(eq(product.id, productId));
      prod = await requireProduct(db, productId);
    } catch (err) {
      if (!isShopFailure(err)) throw err;
    }
  }

  if (prod.kcal !== null && prod.proteinG !== null && prod.carbsG !== null && prod.fatG !== null) {
    await db
      .update(ingredient)
      .set({
        kcal: prod.kcal,
        proteinG: prod.proteinG,
        carbsG: prod.carbsG,
        fatG: prod.fatG,
        ...productFibre(prod.fibreG),
        source: 'product',
        nutritionProductId: productId,
        updatedAt: now,
      })
      .where(
        and(
          eq(ingredient.id, ingredientId),
          eq(ingredient.userId, userId),
          eq(ingredient.source, 'estimate'),
          sql`${ingredient.nutritionProductId} is null`,
        ),
      );
  }
}

/** Removes a link. Values already taken from the label stay; only the pointer is cleared. */
export async function unlinkProduct(db: Db, userId: string, ingredientId: string, productId: string): Promise<void> {
  await ownedIngredient(db, userId, ingredientId);
  checkId(productId, 'Product');
  await db.transaction(async (tx) => {
    const [link] = await tx
      .select()
      .from(ingredientProduct)
      .where(and(eq(ingredientProduct.ingredientId, ingredientId), eq(ingredientProduct.productId, productId)));
    if (!link) throw new NotFoundError('Product');
    await tx
      .delete(ingredientProduct)
      .where(and(eq(ingredientProduct.ingredientId, ingredientId), eq(ingredientProduct.productId, productId)));
    await tx
      .update(ingredient)
      .set({ nutritionProductId: null })
      .where(and(eq(ingredient.id, ingredientId), eq(ingredient.nutritionProductId, productId)));
    if (link.preferred) {
      const [next] = await tx
        .select({ productId: ingredientProduct.productId })
        .from(ingredientProduct)
        .where(eq(ingredientProduct.ingredientId, ingredientId))
        .orderBy(asc(ingredientProduct.createdAt))
        .limit(1);
      if (next) {
        await tx
          .update(ingredientProduct)
          .set({ preferred: true })
          .where(and(eq(ingredientProduct.ingredientId, ingredientId), eq(ingredientProduct.productId, next.productId)));
      }
    }
  });
}

export async function setPreferredProduct(
  db: Db,
  userId: string,
  ingredientId: string,
  productId: string,
): Promise<void> {
  await ownedIngredient(db, userId, ingredientId);
  await db.transaction(async (tx) => {
    await requireLink(tx, userId, productId, ingredientId);
    await tx.update(ingredientProduct).set({ preferred: false }).where(eq(ingredientProduct.ingredientId, ingredientId));
    await tx
      .update(ingredientProduct)
      .set({ preferred: true })
      .where(and(eq(ingredientProduct.ingredientId, ingredientId), eq(ingredientProduct.productId, productId)));
  });
}

/** The "Use pack label values" tap: copies the product's nutrition onto the ingredient. */
export async function useProductNutrition(
  db: Db,
  userId: string,
  ingredientId: string,
  productId: string,
): Promise<void> {
  await ownedIngredient(db, userId, ingredientId);
  await requireLink(db, userId, productId, ingredientId);
  const prod = await requireProduct(db, productId);
  if (prod.kcal === null || prod.proteinG === null || prod.carbsG === null || prod.fatG === null) {
    throw new NotFoundError('Nutrition');
  }
  await db
    .update(ingredient)
    .set({
      kcal: prod.kcal,
      proteinG: prod.proteinG,
      carbsG: prod.carbsG,
      fatG: prod.fatG,
      ...productFibre(prod.fibreG),
      source: 'product',
      nutritionProductId: productId,
      updatedAt: new Date(),
    })
    .where(and(eq(ingredient.id, ingredientId), eq(ingredient.userId, userId)));
}

/** Linked products per ingredient, preferred first. Ingredients with no link are left out. */
export async function linkedProducts(
  db: Db,
  userId: string,
  ingredientIds: string[],
): Promise<Map<string, (ProductView & { preferred: boolean })[]>> {
  const out = new Map<string, (ProductView & { preferred: boolean })[]>();
  const valid = ingredientIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (valid.length === 0) return out;
  const rows = await db
    .select({ link: ingredientProduct, product })
    .from(ingredientProduct)
    .innerJoin(product, eq(product.id, ingredientProduct.productId))
    .where(and(eq(ingredientProduct.userId, userId), inArray(ingredientProduct.ingredientId, valid)))
    .orderBy(asc(ingredientProduct.createdAt));
  rows.sort((a, b) => Number(b.link.preferred) - Number(a.link.preferred));
  for (const r of rows) {
    const list = out.get(r.link.ingredientId) ?? [];
    list.push({ ...toView(r.product), preferred: r.link.preferred });
    out.set(r.link.ingredientId, list);
  }
  return out;
}

/** Records a price the owner typed, in rand with at most two decimals. */
export async function typePrice(db: Db, userId: string, productId: string, rand: number, now: Date): Promise<void> {
  const cents = Math.round(rand * 100);
  if (
    typeof rand !== 'number' ||
    !Number.isFinite(rand) ||
    cents < 1 ||
    cents > 1_000_000 ||
    Math.abs(rand * 100 - cents) > 1e-6
  ) {
    throw new ValidationError({ price: PRICE_MESSAGE });
  }
  await db.transaction(async (tx) => {
    await requireLink(tx, userId, productId);
    await tx
      .update(product)
      .set({
        priceCents: cents,
        wasPriceCents: null,
        onSpecial: false,
        priceSource: 'typed',
        checkedAt: now,
        updatedAt: now,
      })
      .where(eq(product.id, productId));
    await tx.insert(priceHistory).values({
      productId,
      priceCents: cents,
      wasPriceCents: null,
      onSpecial: false,
      source: 'typed',
      checkedAt: now,
    });
  });
}

/** Sets the pack size the owner reads off the shelf, for a product that has none or a wrong one. */
export async function setProductPack(
  db: Db,
  userId: string,
  productId: string,
  input: { amount: number; unit: 'g' | 'ml' | 'each' },
): Promise<void> {
  const { amount, unit } = input;
  if (
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount < 1 ||
    amount > 100_000 ||
    !['g', 'ml', 'each'].includes(unit)
  ) {
    throw new ValidationError({ amount: PACK_MESSAGE });
  }
  await requireLink(db, userId, productId);
  await db.update(product).set({ packAmount: amount, packUnit: unit, updatedAt: new Date() }).where(eq(product.id, productId));
}
