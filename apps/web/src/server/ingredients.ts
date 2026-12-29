import { and, asc, eq, inArray, notExists, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  ingredient,
  recipeLine,
  type IngredientKind,
  type IngredientState,
  type NutritionSource,
} from '@/db/schema';
import { kjToKcal } from '@/domain/energy';
import { fibreProblem, fibreToSave } from '@/domain/fibre';
import {
  MAX_MACRO_G,
  labelEnergyProblem,
  normaliseName,
  per100gProblem,
  type LabelFigures,
  type Per100g,
} from '@/domain/nutrition';
import { logUnexpected, NotFoundError, ValidationError } from './errors';
import type { SavedRef } from './meal-ai';
import type { MealServices } from './meal-services';
import { checkId } from './schemas';

export type IngredientRow = typeof ingredient.$inferSelect;

const SAVED_LIMIT = 8;
const USDA_LIMIT = 5;

export function per100gOf(row: IngredientRow): Per100g {
  return { kcal: row.kcal, proteinG: row.proteinG, carbsG: row.carbsG, fatG: row.fatG, fibreG: row.fibreG };
}

export async function listSavedRefs(db: Db, userId: string): Promise<SavedRef[]> {
  const rows = await db
    .select({
      id: ingredient.id,
      name: ingredient.name,
      state: ingredient.state,
      servingG: ingredient.servingG,
      servingName: ingredient.servingName,
    })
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
      logUnexpected('USDA search', err);
    }
  }
  return choices;
}

export type LineTarget = { ingredientId: string | null; name: string; state: IngredientState };
export type MatchChoice = { kind: 'saved'; id: string } | { kind: 'usda'; fdcId: number };

const UNUSABLE_FOOD = "That food's figures look wrong. Choose another.";

/** True when this ingredient was made from this line: same normalised name and state. */
export function madeFromLine(row: Pick<IngredientRow, 'normName' | 'state'>, target: LineTarget): boolean {
  return row.normName === normaliseName(target.name) && row.state === target.state;
}

/** The line's ingredient now. One that has gone since counts as none. */
async function currentOf(db: Db, userId: string, target: LineTarget): Promise<IngredientRow | undefined> {
  if (!target.ingredientId) return undefined;
  const id = checkId(target.ingredientId, 'Ingredient');
  return (await getIngredients(db, userId, [id])).get(id);
}

type Fix = {
  per100g: Per100g;
  source: NutritionSource;
  kind: IngredientKind;
  usdaFdcId: number | null;
  /** A checked serving to store. Absent or without grams leaves the stored serving alone. */
  serving?: ServingInput;
};

/**
 * The figures of a fix as they go on the food already there. Figures from another source may have
 * their fibre looked up again; a rescan of the same label does not ask twice. The same USDA food
 * picked again keeps a figure that USDA does not give.
 */
function fixValues(row: IngredientRow | null, fix: Fix) {
  const sameSource = row !== null && row.source === fix.source && row.usdaFdcId === fix.usdaFdcId;
  const own = fix.per100g.fibreG;
  return {
    ...fix.per100g,
    fibreG: fix.source === 'label' ? fibreToSave(row, own) : (own ?? (sameSource ? row.fibreG : null)),
    source: fix.source,
    kind: fix.kind,
    usdaFdcId: fix.usdaFdcId,
    ...(sameSource ? {} : { fibreCheckedAt: null }),
  };
}

/** Writes a fix onto the ingredient named after the line, creating it if need be. */
async function upsertNamed(db: Db, userId: string, name: string, state: IngredientState, fix: Fix): Promise<string> {
  const serving =
    fix.serving && fix.serving.servingG !== null
      ? { servingG: fix.serving.servingG, servingName: fix.serving.servingName }
      : {};
  const values = { ...fixValues(await findByName(db, userId, name, state), fix), ...serving };
  const [row] = await db
    .insert(ingredient)
    .values({ userId, name: name.trim(), normName: normaliseName(name), state, ...values })
    .onConflictDoUpdate({
      target: [ingredient.userId, ingredient.normName, ingredient.state],
      set: { ...values, updatedAt: new Date() },
    })
    .returning({ id: ingredient.id });
  return row.id;
}

async function overwrite(db: Db, userId: string, row: IngredientRow, fix: Fix): Promise<string> {
  const rows = await db
    .update(ingredient)
    .set({ ...fixValues(row, fix), updatedAt: new Date() })
    .where(and(eq(ingredient.id, row.id), eq(ingredient.userId, userId)))
    .returning({ id: ingredient.id });
  if (rows.length === 0) throw new NotFoundError('Ingredient');
  return rows[0].id;
}

/**
 * Points a line at a food. A saved choice is used as it is. A USDA food overwrites the line's
 * ingredient only when that ingredient was made from this line; a wrong match (the AI's pick or
 * a name lookup) stays untouched, and the ingredient named after the line takes the food instead.
 */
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
  if (!(Number.isInteger(choice.fdcId) && choice.fdcId > 0)) throw new ValidationError({ form: UNUSABLE_FOOD });
  const food = services.usda ? await services.usda.get(choice.fdcId) : null;
  if (!food) throw new NotFoundError('Food');
  if (per100gProblem(food.per100g) !== null) throw new ValidationError({ form: UNUSABLE_FOOD });
  const fix: Fix = { per100g: food.per100g, source: 'usda', kind: 'generic', usdaFdcId: food.fdcId };
  const current = await currentOf(db, userId, target);
  if (current && madeFromLine(current, target)) return overwrite(db, userId, current, fix);
  return upsertNamed(db, userId, target.name, target.state, fix);
}

export type LabelInput = LabelFigures;

export type ServingInput = { servingG: number | null; servingName: string | null };

export const MAX_SERVING_G = 5000;
const MAX_SERVING_NAME = 40;

/** Checks a serving: grams above 0 up to 5,000, a name up to 40 characters. A name without grams is dropped. */
export function checkServing(s: ServingInput): ServingInput {
  if (s.servingG === null) return { servingG: null, servingName: null };
  if (!(Number.isFinite(s.servingG) && s.servingG > 0 && s.servingG <= MAX_SERVING_G)) {
    throw new ValidationError({ servingG: 'Enter a serving size above 0, up to 5,000 g.' });
  }
  const name = (s.servingName ?? '').trim();
  if (name.length > MAX_SERVING_NAME) {
    throw new ValidationError({ servingName: 'Keep the serving name to 40 characters.' });
  }
  return { servingG: s.servingG, servingName: name === '' ? null : name };
}

export function checkLabel(input: LabelInput): Per100g {
  const kcal = input.unit === 'kj' ? kjToKcal(input.value) : input.value;
  const p: Per100g = { kcal, proteinG: input.proteinG, carbsG: input.carbsG, fatG: input.fatG, fibreG: input.fibreG ?? null };
  const fields: Record<string, string> = {};
  const energyProblem = labelEnergyProblem(input.value, input.unit);
  if (energyProblem) fields.value = energyProblem;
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
  const fibre = fibreProblem(input.fibreG);
  if (fibre) fields.fibreG = fibre;
  if (Object.keys(fields).length > 0) throw new ValidationError(fields);
  return p;
}

/**
 * Label values for a line. They update the line's own packaged or estimated ingredient in place.
 * On a generic USDA ingredient they make a separate "<name> (pack)" ingredient, so the USDA food
 * stays intact. A wrong match stays untouched: the ingredient named after the line takes the values.
 */
export async function applyLabel(
  db: Db,
  userId: string,
  target: LineTarget,
  input: LabelInput,
): Promise<string> {
  const p = checkLabel(input);
  const fix: Fix = { per100g: p, source: 'label', kind: 'packaged', usdaFdcId: null };
  const current = await currentOf(db, userId, target);
  if (current && madeFromLine(current, target)) {
    if (current.source !== 'usda') return overwrite(db, userId, current, fix);
  } else if (current) {
    const named = await findByName(db, userId, target.name, target.state);
    if (!named || named.source !== 'usda') return upsertNamed(db, userId, target.name, target.state, fix);
  }
  return upsertNamed(db, userId, `${target.name} (pack)`, target.state, fix);
}

/**
 * Saves a food read off a pack as a packaged ingredient, so it can be logged again. A USDA food of
 * the same name stays intact: the label food then goes in as "<name> (pack)".
 */
export async function saveLabelFood(
  db: Db,
  userId: string,
  name: string,
  input: LabelInput,
  serving?: ServingInput,
): Promise<string> {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 200) throw new ValidationError({ name: 'Enter a name.' });
  const fix: Fix = {
    per100g: checkLabel(input),
    source: 'label',
    kind: 'packaged',
    usdaFdcId: null,
    serving: serving ? checkServing(serving) : undefined,
  };
  const existing = await findByName(db, userId, trimmed, 'na');
  if (existing && existing.source === 'usda') return upsertNamed(db, userId, `${trimmed.slice(0, 200 - ' (pack)'.length).trim()} (pack)`, 'na', fix);
  return upsertNamed(db, userId, trimmed, 'na', fix);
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
