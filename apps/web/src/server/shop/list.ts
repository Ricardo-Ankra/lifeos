import { and, asc, desc, eq, gte, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { eater, ingredient, planItem, planItemEater, priceRun, recipe, recipeLine, shopMark } from '@/db/schema';
import { addDays, type Day } from '@/domain/dates';
import { bestPacks, gramsPerItemFrom, rawGrams, scaledGrams, type PackOption } from '@/domain/shopping';
import { AISLES } from '@/shops/woolworths/parse';
import { NotFoundError, ValidationError } from '../errors';
import { checkPlanWeek } from '../plan';
import { checkId } from '../schemas';
import { linkedProducts, type ProductView } from './catalogue';
import type { ShopServices } from './services';

export type ListLine = {
  ingredientId: string;
  name: string;
  needed: number;
  unit: 'g' | 'ml' | 'each';
  aisle: string;
  products: (ProductView & { preferred: boolean })[];
  picks: { product: ProductView; count: number }[];
  priceCents: number | null;
  estimate: boolean;
  problem: 'pick-product' | 'set-pack-size' | 'set-grams-per-item' | null;
  checkPrice: boolean;
  ticked: boolean;
  alreadyHave: boolean;
};

export type NotOnList = {
  kind: 'no-ingredient' | 'no-grams' | 'set-raw-weight';
  text: string;
  recipeName: string;
  ingredientId: string | null;
};

export type ShoppingList = {
  weekStart: Day;
  hasMeals: boolean;
  groups: { aisle: string; lines: ListLine[] }[];
  notOnList: NotOnList[];
  totalCents: number;
  notPriced: number;
  lastRefresh: Date | null;
};

const DAY_MS = 86_400_000;
const SHOP_PRICE_MAX_AGE_MS = 3 * DAY_MS;
const TYPED_PRICE_MAX_AGE_MS = 14 * DAY_MS;
const RAW_MESSAGE = 'Enter grams from 10 to 300.';
const ITEM_MESSAGE = 'Enter grams from 1 to 2,000.';

type IngredientRow = typeof ingredient.$inferSelect;

function isOldPrice(p: ProductView, now: Date): boolean {
  if (p.priceCents === null) return false;
  if (p.checkedAt === null) return true;
  const limit = p.priceSource === 'typed' ? TYPED_PRICE_MAX_AGE_MS : SHOP_PRICE_MAX_AGE_MS;
  return now.getTime() - p.checkedAt.getTime() > limit;
}

function strip(p: ProductView & { preferred: boolean }): ProductView {
  const view: ProductView & { preferred?: boolean } = { ...p };
  delete view.preferred;
  return view;
}

async function ownedIngredient(db: Db, userId: string, id: string): Promise<IngredientRow> {
  checkId(id, 'Ingredient');
  const [row] = await db
    .select()
    .from(ingredient)
    .where(and(eq(ingredient.id, id), eq(ingredient.userId, userId)));
  if (!row) throw new NotFoundError('Ingredient');
  return row;
}

export async function loadShoppingList(db: Db, userId: string, weekStart: Day, now: Date): Promise<ShoppingList> {
  checkPlanWeek(weekStart, now);
  const items = await db
    .select()
    .from(planItem)
    .where(
      and(
        eq(planItem.userId, userId),
        eq(planItem.skipped, false),
        gte(planItem.day, weekStart),
        lte(planItem.day, addDays(weekStart, 6)),
      ),
    )
    .orderBy(asc(planItem.day), asc(planItem.position));

  const [refresh] = await db
    .select({ at: priceRun.finishedAt })
    .from(priceRun)
    .where(and(eq(priceRun.outcome, 'ok'), isNotNull(priceRun.finishedAt)))
    .orderBy(desc(priceRun.finishedAt))
    .limit(1);
  const lastRefresh = refresh?.at ?? null;

  if (items.length === 0) {
    return { weekStart, hasMeals: false, groups: [], notOnList: [], totalCents: 0, notPriced: 0, lastRefresh };
  }

  const itemIds = items.map((i) => i.id);
  const recipeIds = [...new Set(items.map((i) => i.recipeId))];
  const [eaterRows, recipes, lines] = await Promise.all([
    db
      .select({ planItemId: planItemEater.planItemId, factor: eater.portionFactor })
      .from(planItemEater)
      .innerJoin(eater, eq(eater.id, planItemEater.eaterId))
      .where(and(inArray(planItemEater.planItemId, itemIds), eq(eater.userId, userId))),
    db
      .select()
      .from(recipe)
      .where(and(eq(recipe.userId, userId), inArray(recipe.id, recipeIds))),
    db
      .select()
      .from(recipeLine)
      .where(inArray(recipeLine.recipeId, recipeIds))
      .orderBy(asc(recipeLine.position)),
  ]);
  const factors = new Map<string, number[]>();
  for (const r of eaterRows) factors.set(r.planItemId, [...(factors.get(r.planItemId) ?? []), r.factor]);
  const recipeById = new Map(recipes.map((r) => [r.id, r]));
  const linesByRecipe = new Map<string, (typeof lines)[number][]>();
  for (const l of lines) linesByRecipe.set(l.recipeId, [...(linesByRecipe.get(l.recipeId) ?? []), l]);

  const lineIngredientIds = [...new Set(lines.map((l) => l.ingredientId).filter((id): id is string => id !== null))];
  const ingredients = new Map<string, IngredientRow>();
  const loadIngredients = async (ids: string[]) => {
    const missing = ids.filter((id) => !ingredients.has(id));
    if (missing.length === 0) return;
    const rows = await db
      .select()
      .from(ingredient)
      .where(and(eq(ingredient.userId, userId), inArray(ingredient.id, missing)));
    for (const r of rows) ingredients.set(r.id, r);
  };
  await loadIngredients(lineIngredientIds);
  await loadIngredients(
    [...ingredients.values()].map((i) => i.rawIngredientId).filter((id): id is string => id !== null),
  );

  const grams = new Map<string, number>();
  const notOnList: NotOnList[] = [];
  const seenNot = new Set<string>();
  const addNot = (n: NotOnList) => {
    const key = `${n.kind}|${n.recipeName}|${n.text}|${n.ingredientId ?? ''}`;
    if (seenNot.has(key)) return;
    seenNot.add(key);
    notOnList.push(n);
  };

  for (const item of items) {
    const r = recipeById.get(item.recipeId);
    if (!r) continue;
    const fs = factors.get(item.id) ?? [];
    for (const l of linesByRecipe.get(item.recipeId) ?? []) {
      const text = l.sourceText || l.name;
      const ing = l.ingredientId ? ingredients.get(l.ingredientId) : undefined;
      if (!l.ingredientId || !ing) {
        addNot({ kind: 'no-ingredient', text, recipeName: r.name, ingredientId: null });
        continue;
      }
      if (l.grams === null || !(l.grams > 0)) {
        addNot({ kind: 'no-grams', text, recipeName: r.name, ingredientId: ing.id });
        continue;
      }
      let target = ing.id;
      let g = scaledGrams(l.grams, fs, r.portions);
      if (ing.state === 'cooked') {
        const raw = ing.rawIngredientId ? ingredients.get(ing.rawIngredientId) : undefined;
        if (raw && ing.rawGramsPer100Cooked !== null) {
          target = raw.id;
          g = rawGrams(g, ing.rawGramsPer100Cooked);
        } else if (!ing.boughtAsIs) {
          addNot({ kind: 'set-raw-weight', text, recipeName: r.name, ingredientId: ing.id });
          continue;
        }
      }
      grams.set(target, (grams.get(target) ?? 0) + g);
    }
  }

  const ids = [...grams.keys()];
  const [linked, marks, itemLines] = await Promise.all([
    linkedProducts(db, userId, ids),
    db
      .select()
      .from(shopMark)
      .where(and(eq(shopMark.userId, userId), eq(shopMark.weekStart, weekStart))),
    ids.length === 0
      ? Promise.resolve([])
      : db
          .select({
            ingredientId: recipeLine.ingredientId,
            quantity: recipeLine.quantity,
            unit: recipeLine.unit,
            grams: recipeLine.grams,
          })
          .from(recipeLine)
          .innerJoin(recipe, eq(recipe.id, recipeLine.recipeId))
          .where(and(eq(recipe.userId, userId), inArray(recipeLine.ingredientId, ids))),
  ]);
  const markBy = new Map(marks.map((m) => [m.ingredientId, m]));
  await loadIngredients(ids);

  const out: ListLine[] = [];
  for (const [id, needGrams] of grams) {
    const ing = ingredients.get(id);
    if (!ing) continue;
    const products = linked.get(id) ?? [];
    const preferred = products.find((p) => p.preferred) ?? products[0];
    const mark = markBy.get(id);
    const base = {
      ingredientId: id,
      name: ing.name,
      products,
      picks: [] as ListLine['picks'],
      priceCents: null as number | null,
      estimate: false,
      checkPrice: false,
      ticked: mark?.ticked ?? false,
      alreadyHave: mark?.alreadyHave ?? false,
      aisle: preferred?.aisle ?? 'Other',
    };
    if (!preferred) {
      out.push({ ...base, needed: needGrams, unit: 'g', problem: 'pick-product' });
      continue;
    }

    let unit: 'g' | 'ml' | 'each' = 'g';
    let needed = needGrams;
    if (preferred.pack?.unit === 'each') {
      const perItem = ing.gramsPerItem ?? gramsPerItemFrom(itemLines.filter((l) => l.ingredientId === id));
      if (perItem === null || !(perItem > 0)) {
        out.push({ ...base, needed: needGrams, unit: 'g', problem: 'set-grams-per-item' });
        continue;
      }
      unit = 'each';
      needed = needGrams / perItem;
    }

    const usable = products.filter((p) =>
      p.pack !== null && (unit === 'each' ? p.pack.unit === 'each' : p.pack.unit === 'g' || p.pack.unit === 'ml'),
    );
    if (usable.length === 0) {
      out.push({ ...base, needed, unit, problem: 'set-pack-size' });
      continue;
    }
    const options: PackOption[] = usable.map((p) => ({
      productId: p.id,
      amount: Math.max(1, Math.round(p.pack!.amount)),
      priceCents: p.priceCents,
      soldByWeight: p.pack!.soldByWeight,
    }));
    const choice = bestPacks(needed, options);
    const byId = new Map(products.map((p) => [p.id, p]));
    const picks = (choice?.picks ?? []).map((k) => ({ product: strip(byId.get(k.productId)!), count: k.count }));
    out.push({
      ...base,
      needed,
      unit,
      picks,
      priceCents: choice ? choice.priceCents : null,
      estimate: choice?.estimate ?? false,
      problem: null,
      checkPrice: picks.some((k) => isOldPrice(k.product, now)),
    });
  }

  const rank = (aisle: string) => {
    const i = AISLES.indexOf(aisle);
    return i === -1 ? AISLES.length : i;
  };
  const groups: ShoppingList['groups'] = [];
  for (const aisle of [...new Set(out.map((l) => l.aisle))].sort((a, b) => rank(a) - rank(b))) {
    const inAisle = out
      .filter((l) => l.aisle === aisle)
      .sort((a, b) => Number(a.alreadyHave) - Number(b.alreadyHave) || a.name.localeCompare(b.name));
    groups.push({ aisle, lines: inAisle });
  }

  const counted = out.filter((l) => !l.alreadyHave);
  return {
    weekStart,
    hasMeals: true,
    groups,
    notOnList,
    totalCents: counted.reduce((s, l) => s + (l.priceCents ?? 0), 0),
    notPriced: counted.filter((l) => l.priceCents === null).length,
    lastRefresh,
  };
}

export async function setMark(
  db: Db,
  userId: string,
  weekStart: Day,
  ingredientId: string,
  mark: { ticked?: boolean; alreadyHave?: boolean },
  now: Date,
): Promise<void> {
  checkPlanWeek(weekStart, now);
  await ownedIngredient(db, userId, ingredientId);
  const change = {
    ...(typeof mark.ticked === 'boolean' ? { ticked: mark.ticked } : {}),
    ...(typeof mark.alreadyHave === 'boolean' ? { alreadyHave: mark.alreadyHave } : {}),
  };
  await db
    .insert(shopMark)
    .values({ userId, weekStart, ingredientId, ...change })
    .onConflictDoUpdate({
      target: [shopMark.userId, shopMark.weekStart, shopMark.ingredientId],
      set: { ...change, updatedAt: now },
    });
}

function checkRawGrams(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 10 ||
    value > 300 ||
    Math.abs(value * 10 - Math.round(value * 10)) > 1e-6
  ) {
    throw new ValidationError({ grams: RAW_MESSAGE });
  }
  return value;
}

async function rawAndCooked(db: Db, userId: string, cookedId: string, rawId: string) {
  const cooked = await ownedIngredient(db, userId, cookedId);
  const raw = await ownedIngredient(db, userId, rawId);
  if (raw.state !== 'raw' || raw.id === cooked.id) throw new NotFoundError('Ingredient');
  return { cooked, raw };
}

export async function setRawLink(
  db: Db,
  userId: string,
  cookedId: string,
  rawId: string,
  rawPer100Cooked: number,
): Promise<void> {
  const value = checkRawGrams(rawPer100Cooked);
  await rawAndCooked(db, userId, cookedId, rawId);
  await db
    .update(ingredient)
    .set({ rawIngredientId: rawId, rawGramsPer100Cooked: value, updatedAt: new Date() })
    .where(and(eq(ingredient.id, cookedId), eq(ingredient.userId, userId)));
}

/** The AI's guess at raw grams per 100 g cooked, or null when it is unknown or outside 10 to 300. */
export async function suggestRawYield(
  db: Db,
  userId: string,
  services: ShopServices,
  cookedId: string,
  rawId: string,
): Promise<number | null> {
  const { cooked, raw } = await rawAndCooked(db, userId, cookedId, rawId);
  const value = await services.ai.rawYield(cooked.name, raw.name);
  try {
    return value === null ? null : checkRawGrams(value);
  } catch {
    return null;
  }
}

export async function setBoughtAsIs(db: Db, userId: string, ingredientId: string, value: boolean): Promise<void> {
  await ownedIngredient(db, userId, ingredientId);
  await db
    .update(ingredient)
    .set({ boughtAsIs: value === true, updatedAt: new Date() })
    .where(and(eq(ingredient.id, ingredientId), eq(ingredient.userId, userId)));
}

export async function setGramsPerItem(db: Db, userId: string, ingredientId: string, grams: number): Promise<void> {
  if (typeof grams !== 'number' || !Number.isFinite(grams) || grams < 1 || grams > 2000) {
    throw new ValidationError({ grams: ITEM_MESSAGE });
  }
  await ownedIngredient(db, userId, ingredientId);
  await db
    .update(ingredient)
    .set({ gramsPerItem: grams, updatedAt: new Date() })
    .where(and(eq(ingredient.id, ingredientId), eq(ingredient.userId, userId)));
}

function wordsOf(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 3)
      .map((w) => (w.endsWith('s') ? w.slice(0, -1) : w)),
  );
}

/** Raw ingredients sharing a word with the cooked one, most shared words first, then by name. */
export async function rawCandidates(db: Db, userId: string, cookedId: string): Promise<{ id: string; name: string }[]> {
  const cooked = await ownedIngredient(db, userId, cookedId);
  const wanted = wordsOf(cooked.name);
  const raws = await db
    .select({ id: ingredient.id, name: ingredient.name })
    .from(ingredient)
    .where(and(eq(ingredient.userId, userId), eq(ingredient.state, 'raw')));
  return raws
    .map((r) => ({ ...r, score: [...wordsOf(r.name)].filter((w) => wanted.has(w)).length }))
    .filter((r) => r.score > 0 && r.id !== cooked.id)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map(({ id, name }) => ({ id, name }));
}
