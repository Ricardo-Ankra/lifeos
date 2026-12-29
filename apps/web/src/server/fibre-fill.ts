import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, product } from '@/db/schema';
import { cleanFibre, fibreOrNone } from '@/domain/fibre';
import { ShopBlockedError, ShopUnavailableError, type ShopClient } from '@/shops/woolworths/client';
import { logUnexpected } from './errors';
import type { MealAi } from './meal-ai';
import type { UsdaClient } from './usda';

/** A null client leaves its foods for the next run. */
export type FillServices = { ai: MealAi; usda: UsdaClient | null; shop: ShopClient | null };

const MAX_USDA = 30;
const MAX_PAGES = 10;
const MAX_AI = 20;
const USDA_AT_ONCE = 5;
/** The AI call gives up by itself after 20 seconds more, so a run takes at most 40. */
const LOOKUP_MS = 20_000;

/** A saved food without fibre that has not been looked up, with the source it had when picked. */
async function pendingFoods(db: Db) {
  return db
    .select({
      id: ingredient.id,
      name: ingredient.name,
      state: ingredient.state,
      kind: ingredient.kind,
      source: ingredient.source,
      usdaFdcId: ingredient.usdaFdcId,
      productId: ingredient.nutritionProductId,
      pagePath: product.pagePath,
    })
    .from(ingredient)
    .leftJoin(product, eq(product.id, ingredient.nutritionProductId))
    .where(and(isNull(ingredient.fibreG), isNull(ingredient.fibreCheckedAt)))
    .orderBy(asc(ingredient.createdAt), asc(ingredient.id));
}
type Food = Awaited<ReturnType<typeof pendingFoods>>[number];
type UsdaFood = Food & { usdaFdcId: number };
type Page = { productId: string; path: string; foods: Food[] };

/** This run's share: foods with a USDA number, product pages with the foods on them, and the rest. */
function pick(foods: Food[]): { usda: UsdaFood[]; pages: Page[]; others: Food[] } {
  const usda: UsdaFood[] = [];
  const pages = new Map<string, Page>();
  const others: Food[] = [];
  for (const food of foods) {
    if (food.source === 'usda' && food.usdaFdcId !== null) {
      usda.push({ ...food, usdaFdcId: food.usdaFdcId });
    } else if (food.source === 'product' && food.productId !== null && food.pagePath !== null) {
      const page = pages.get(food.productId);
      if (page) page.foods.push(food);
      else pages.set(food.productId, { productId: food.productId, path: food.pagePath, foods: [food] });
    } else {
      others.push(food);
    }
  }
  return { usda: usda.slice(0, MAX_USDA), pages: [...pages.values()].slice(0, MAX_PAGES), others: others.slice(0, MAX_AI) };
}

/** Settles a food, unless its fibre or its source changed since it was picked. */
async function settle(db: Db, food: Food, fibreG: number | null, now: Date): Promise<void> {
  await db
    .update(ingredient)
    .set({ fibreG, fibreCheckedAt: now })
    .where(
      and(
        eq(ingredient.id, food.id),
        isNull(ingredient.fibreG),
        isNull(ingredient.fibreCheckedAt),
        eq(ingredient.source, food.source),
        food.usdaFdcId === null ? isNull(ingredient.usdaFdcId) : eq(ingredient.usdaFdcId, food.usdaFdcId),
        food.productId === null
          ? isNull(ingredient.nutritionProductId)
          : eq(ingredient.nutritionProductId, food.productId),
      ),
    );
}

/** The page's fibre, or null when it gives none, is gone, or robots.txt disallows it. */
async function pageFibre(shop: ShopClient, path: string): Promise<number | null> {
  try {
    return cleanFibre((await shop.getProduct(path)).per100g?.fibreG);
  } catch (err) {
    if (err instanceof ShopBlockedError && err.reason === 'robots') return null;
    if (err instanceof ShopUnavailableError && (err.status === 404 || err.status === 410)) return null;
    throw err;
  }
}

/** Runs a part of the job. A failure ends that part only. */
async function part(what: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (err) {
    logUnexpected(what, err);
  }
}

/** Resolves when `work` does or after `ms`, whichever is first. */
async function within(ms: number, work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

/**
 * Looks saved foods' fibre up once, at the source their other figures came from. A food whose source
 * has none goes to the AI, which may only say that it has none; an AI estimate takes the AI's figure.
 * Only fibre is written. Never throws for a source that fails; that food is tried again next run.
 */
export async function fillFibre(
  db: Db,
  services: FillServices,
  opts: { now: () => Date; lookupMs?: number },
): Promise<void> {
  const { ai, usda, shop } = services;
  const picked = pick(await pendingFoods(db));
  const withoutFigure = new Set<Food>();
  // Set when the time is up, so an answer that arrives later is dropped.
  let over = false;

  const found = async (foods: Food[], fibreG: number | null) => {
    for (const food of foods) {
      if (fibreG === null) withoutFigure.add(food);
      else await settle(db, food, fibreG, opts.now());
    }
  };

  async function fromUsda(client: UsdaClient): Promise<void> {
    const queue = [...picked.usda];
    let failed = false;
    const worker = async () => {
      for (let food = queue.shift(); food && !over && !failed; food = queue.shift()) {
        try {
          const answer = await client.get(food.usdaFdcId);
          if (!over) await found([food], cleanFibre(answer?.per100g.fibreG));
        } catch (err) {
          failed = true;
          throw err;
        }
      }
    };
    const ends = await Promise.allSettled(Array.from({ length: USDA_AT_ONCE }, worker));
    const failure = ends.find((end) => end.status === 'rejected');
    if (failure) throw failure.reason;
  }

  /** A page that fails is passed over, so it cannot hold back the rest. A block ends the reading. */
  async function fromPages(client: ShopClient): Promise<void> {
    let failure: ShopUnavailableError | null = null;
    for (const page of picked.pages) {
      if (over) return;
      let fibreG: number | null;
      try {
        fibreG = await pageFibre(client, page.path);
      } catch (err) {
        if (!(err instanceof ShopUnavailableError)) throw err;
        failure ??= err;
        continue;
      }
      if (over) return;
      if (fibreG !== null) await db.update(product).set({ fibreG }).where(eq(product.id, page.productId));
      await found(page.foods, fibreG);
    }
    if (failure) throw failure;
  }

  await within(
    opts.lookupMs ?? LOOKUP_MS,
    Promise.all([
      usda && part('Fibre from USDA', () => fromUsda(usda)),
      shop && part('Fibre from Woolworths pages', () => fromPages(shop)),
    ]),
  );
  over = true;

  await part('Fibre from the AI', async () => {
    const list = [...withoutFigure, ...picked.others].slice(0, MAX_AI);
    if (list.length === 0) return;
    const answers = await ai.resolve(
      list.map(({ name, state, kind }, key) => ({ key, name, state, kind, candidates: [] })),
    );
    const byKey = new Map(answers.map((a) => [a.key, cleanFibre(a.estimate?.fibreG)]));
    for (const [key, food] of list.entries()) {
      // Left out of the answer, so not looked up yet: it is asked about again next run.
      const says = byKey.get(key);
      if (says === undefined) continue;
      await settle(db, food, food.source === 'estimate' ? says : fibreOrNone(null, says), opts.now());
    }
  });
}
