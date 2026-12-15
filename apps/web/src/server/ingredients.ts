import { and, asc, eq, inArray, notExists, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  ingredient,
  recipeLine,
  type IngredientKind,
  type IngredientState,
  type NutritionSource,
} from '@/db/schema';
import { kjToKcal, type EnergyUnit } from '@/domain/energy';
import {
  MAX_KCAL_PER_100G,
  MAX_MACRO_G,
  normaliseName,
  per100gProblem,
  type Per100g,
} from '@/domain/nutrition';
import { NotFoundError, ValidationError } from './errors';
import type { SavedRef } from './meal-ai';
import type { MealServices } from './meal-services';
import { checkId } from './schemas';

export type IngredientRow = typeof ingredient.$inferSelect;

const SAVED_LIMIT = 8;
const USDA_LIMIT = 5;

export function per100gOf(row: IngredientRow): Per100g {
  return { kcal: row.kcal, proteinG: row.proteinG, carbsG: row.carbsG, fatG: row.fatG };
}

export async function listSavedRefs(db: Db, userId: string): Promise<SavedRef[]> {
  const rows = await db
    .select({ id: ingredient.id, name: ingredient.name, state: ingredient.state })
    .from(ingredient)
    .where(eq(ingredient.userId, userId))
    .orderBy(asc(ingredient.normName));
  return rows;
}

export async function findByName(
  db: Db,
  userId: string,
  name: string,
  state: IngredientState,
): Promise<IngredientRow | null> {
  const [row] = await db
    .select()
    .from(ingredient)
    .where(
      and(eq(ingredient.userId, userId), eq(ingredient.normName, normaliseName(name)), eq(ingredient.state, state)),
    );
  return row ?? null;
}

export async function createIngredient(
  db: Db,
  userId: string,
  v: {
    name: string;
    state: IngredientState;
    kind: IngredientKind;
    per100g: Per100g;
    source: NutritionSource;
    usdaFdcId?: number | null;
  },
): Promise<IngredientRow> {
  const [created] = await db
    .insert(ingredient)
    .values({
      userId,
      name: v.name.trim(),
      normName: normaliseName(v.name),
      state: v.state,
      kind: v.kind,
      ...v.per100g,
      source: v.source,
      usdaFdcId: v.usdaFdcId ?? null,
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const existing = await findByName(db, userId, v.name, v.state);
  if (!existing) throw new Error('Ingredient vanished after a conflict.');
  return existing;
}

export async function getIngredients(
  db: Db,
  userId: string,
  ids: string[],
): Promise<Map<string, IngredientRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(ingredient)
    .where(and(eq(ingredient.userId, userId), inArray(ingredient.id, ids)));
  return new Map(rows.map((r) => [r.id, r]));
}

export type FoodChoice =
  | { kind: 'saved'; id: string; name: string; source: NutritionSource; per100g: Per100g }
  | { kind: 'usda'; fdcId: number; name: string; per100g: Per100g };

export async function searchFoods(
  db: Db,
  userId: string,
  query: string,
  services: MealServices,
): Promise<FoodChoice[]> {
  const q = normaliseName(query);
  if (!q) return [];
  const saved = await db
    .select()
    .from(ingredient)
    .where(and(eq(ingredient.userId, userId), sql`position(${q} in ${ingredient.normName}) > 0`))
    .orderBy(asc(ingredient.normName))
    .limit(SAVED_LIMIT);
  const choices: FoodChoice[] = saved.map((r) => ({
    kind: 'saved',
    id: r.id,
    name: r.name,
    source: r.source,
    per100g: per100gOf(r),
  }));
  if (services.usda) {
    try {
      const found = (await services.usda.search(query.trim())).filter((c) => per100gProblem(c.per100g) === null);
      for (const c of found.slice(0, USDA_LIMIT)) {
        choices.push({ kind: 'usda', fdcId: c.fdcId, name: c.description, per100g: c.per100g });
      }
    } catch (err) {
      console.error(`USDA search failed: ${err instanceof Error ? err.name : typeof err}`);
    }
  }
  return choices;
}

export type LineTarget = { ingredientId: string | null; name: string; state: IngredientState };
export type MatchChoice = { kind: 'saved'; id: string } | { kind: 'usda'; fdcId: number };

export async function applyMatch(
  db: Db,
  userId: string,
  target: LineTarget,
  choice: MatchChoice,
  services: MealServices,
): Promise<string> {
  if (choice.kind === 'saved') {
    checkId(choice.id, 'Ingredient');
    const found = await getIngredients(db, userId, [choice.id]);
    if (!found.has(choice.id)) throw new NotFoundError('Ingredient');
    return choice.id;
  }
  const food = services.usda ? await services.usda.get(choice.fdcId) : null;
  if (!food) throw new NotFoundError('Food');
  if (per100gProblem(food.per100g) !== null) {
    throw new ValidationError({ form: "That food's figures look wrong. Choose another." });
  }
  if (target.ingredientId) {
    checkId(target.ingredientId, 'Ingredient');
    const rows = await db
      .update(ingredient)
      .set({ ...food.per100g, source: 'usda', kind: 'generic', usdaFdcId: food.fdcId, updatedAt: new Date() })
      .where(and(eq(ingredient.id, target.ingredientId), eq(ingredient.userId, userId)))
      .returning({ id: ingredient.id });
    if (rows.length === 0) throw new NotFoundError('Ingredient');
    return rows[0].id;
  }
  const row = await createIngredient(db, userId, {
    name: target.name,
    state: target.state,
    kind: 'generic',
    per100g: food.per100g,
    source: 'usda',
    usdaFdcId: food.fdcId,
  });
  return row.id;
}

export type LabelInput = { value: number; unit: EnergyUnit; proteinG: number; carbsG: number; fatG: number };

const KJ_PER_KCAL = 4.184;

function checkLabel(input: LabelInput): Per100g {
  const kcal = input.unit === 'kj' ? kjToKcal(input.value) : input.value;
  const p: Per100g = { kcal, proteinG: input.proteinG, carbsG: input.carbsG, fatG: input.fatG };
  const fields: Record<string, string> = {};
  if (!(Number.isFinite(input.value) && input.value >= 0 && kcal <= MAX_KCAL_PER_100G)) {
    fields.value =
      input.unit === 'kj'
        ? `Enter energy from 0 up to ${Math.floor(MAX_KCAL_PER_100G * KJ_PER_KCAL).toLocaleString('en-ZA')} kJ per 100 g.`
        : `Enter energy from 0 up to ${MAX_KCAL_PER_100G} kcal per 100 g.`;
  }
  const macros: [string, string, number][] = [
    ['proteinG', 'Protein', input.proteinG],
    ['carbsG', 'Carbs', input.carbsG],
    ['fatG', 'Fat', input.fatG],
  ];
  for (const [key, label, g] of macros) {
    if (!(Number.isFinite(g) && g >= 0 && g <= MAX_MACRO_G)) {
      fields[key] = `${label} per 100 g must be between 0 and ${MAX_MACRO_G} g.`;
    }
  }
  const problem = per100gProblem(p);
  if (Object.keys(fields).length === 0 && problem) fields.value = problem;
  if (Object.keys(fields).length > 0) throw new ValidationError(fields);
  return p;
}

export async function applyLabel(
  db: Db,
  userId: string,
  target: LineTarget,
  input: LabelInput,
): Promise<string> {
  const p = checkLabel(input);
  const current = target.ingredientId
    ? (await getIngredients(db, userId, [checkId(target.ingredientId, 'Ingredient')])).get(target.ingredientId)
    : undefined;
  let id: string;
  if (current && current.source !== 'usda') {
    id = current.id;
  } else {
    const pack = await createIngredient(db, userId, {
      name: `${target.name} (pack)`,
      state: target.state,
      kind: 'packaged',
      per100g: p,
      source: 'label',
    });
    id = pack.id;
  }
  await db
    .update(ingredient)
    .set({ ...p, source: 'label', kind: 'packaged', usdaFdcId: null, updatedAt: new Date() })
    .where(and(eq(ingredient.id, id), eq(ingredient.userId, userId)));
  return id;
}

export async function deleteIfUnused(db: Db, userId: string, ingredientId: string): Promise<void> {
  checkId(ingredientId, 'Ingredient');
  await db.delete(ingredient).where(
    and(
      eq(ingredient.id, ingredientId),
      eq(ingredient.userId, userId),
      notExists(db.select({ one: sql`1` }).from(recipeLine).where(eq(recipeLine.ingredientId, ingredient.id))),
    ),
  );
}
