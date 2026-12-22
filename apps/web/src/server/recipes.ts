import { and, asc, desc, eq, inArray, isNotNull, max, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, recipe, recipeLine, type IngredientState, type NutritionSource } from '@/db/schema';
import { addUp, divide, forGrams, normaliseName, type Nutrition, type Per100g } from '@/domain/nutrition';
import { NotFoundError, ValidationError } from './errors';
import { getIngredients, per100gOf, type IngredientRow } from './ingredients';
import type { MealServices } from './meal-services';
import { checkId } from './schemas';
import { workOut, type Kept } from './work-out';

export { NotFoundError, ValidationError } from './errors';
export { labelLine, matchLine, removeLine, setLineGrams } from './line-fixes';

export type RecipeInput = { name: string; portions: number; text: string; notes?: string };

export type LineView = {
  id: string;
  sourceText: string;
  name: string;
  state: IngredientState;
  grams: number | null;
  ingredient: { id: string; name: string; source: NutritionSource; per100g: Per100g } | null;
  nutrition: Nutrition | null;
};

export type RecipeView = {
  id: string;
  name: string;
  portions: number;
  ingredientText: string;
  notes: string | null;
  lines: LineView[];
  total: Nutrition;
  perPortion: Nutrition;
  estimated: string[];
  needsFixing: string[];
};

const MAX_NAME = 100;
const MAX_PORTIONS = 50;
const MAX_NOTES = 1000;
const COPY_SUFFIX = ' (copy)';

type RecipeRow = typeof recipe.$inferSelect;
type LineRow = typeof recipeLine.$inferSelect;

function checkInput(input: RecipeInput): { name: string; portions: number; notes: string | null } {
  const fields: Record<string, string> = {};
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length === 0) fields.name = 'Enter a name.';
  else if (name.length > MAX_NAME) fields.name = `Keep the name to ${MAX_NAME} characters.`;
  if (!(Number.isInteger(input.portions) && input.portions >= 1 && input.portions <= MAX_PORTIONS)) {
    fields.portions = `Enter a whole number of portions from 1 to ${MAX_PORTIONS}.`;
  }
  const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
  if (notes.length > MAX_NOTES) fields.notes = 'Keep the notes to 1,000 characters.';
  if (Object.keys(fields).length > 0) throw new ValidationError(fields);
  return { name, portions: input.portions, notes: notes.length > 0 ? notes : null };
}

async function ownedRecipe(db: Db, userId: string, id: string): Promise<RecipeRow> {
  checkId(id, 'Recipe');
  const [row] = await db
    .select()
    .from(recipe)
    .where(and(eq(recipe.id, id), eq(recipe.userId, userId)));
  if (!row) throw new NotFoundError('Recipe');
  return row;
}

async function linesOf(db: Db, recipeIds: string[]): Promise<LineRow[]> {
  if (recipeIds.length === 0) return [];
  return db
    .select()
    .from(recipeLine)
    .where(inArray(recipeLine.recipeId, recipeIds))
    .orderBy(asc(recipeLine.position));
}

/** What to call a line: its name, or its original text when the parser left the name blank. */
export function lineLabel(line: { name: string; sourceText: string }): string {
  return normaliseName(line.name) ? line.name : line.sourceText;
}

function viewOf(row: RecipeRow, lines: LineRow[], byId: Map<string, IngredientRow>): RecipeView {
  const lineViews: LineView[] = lines.map((l) => {
    const ing = l.ingredientId ? byId.get(l.ingredientId) : undefined;
    return {
      id: l.id,
      sourceText: l.sourceText,
      name: l.name,
      state: l.state,
      grams: l.grams,
      ingredient: ing ? { id: ing.id, name: ing.name, source: ing.source, per100g: per100gOf(ing) } : null,
      nutrition: ing && l.grams !== null ? forGrams(per100gOf(ing), l.grams) : null,
    };
  });
  const total = addUp(lineViews.flatMap((l) => (l.nutrition ? [l.nutrition] : [])));
  return {
    id: row.id,
    name: row.name,
    portions: row.portions,
    ingredientText: row.ingredientText,
    notes: row.notes,
    lines: lineViews,
    total,
    perPortion: divide(total, row.portions),
    estimated: lineViews.filter((l) => l.ingredient?.source === 'estimate').map((l) => l.name),
    needsFixing: lineViews.filter((l) => l.nutrition === null).map(lineLabel),
  };
}

async function viewsOf(db: Db, userId: string, rows: RecipeRow[]): Promise<RecipeView[]> {
  const lines = await linesOf(
    db,
    rows.map((r) => r.id),
  );
  const ids = [...new Set(lines.flatMap((l) => (l.ingredientId ? [l.ingredientId] : [])))];
  const byId = await getIngredients(db, userId, ids);
  return rows.map((r) =>
    viewOf(
      r,
      lines.filter((l) => l.recipeId === r.id),
      byId,
    ),
  );
}

export async function saveRecipe(
  db: Db,
  userId: string,
  id: string | null,
  input: RecipeInput,
  services: MealServices,
): Promise<string> {
  const { name, portions, notes } = checkInput(input);
  const existing = id === null ? null : await ownedRecipe(db, userId, id);
  const ingredientText = typeof input.text === 'string' ? input.text.trim() : '';
  if (existing && ingredientText === existing.ingredientText) {
    // Same ingredients: no AI call, and the lines and their fixes stay exactly as they are.
    await db
      .update(recipe)
      .set({ name, portions, notes, updatedAt: new Date() })
      .where(and(eq(recipe.id, existing.id), eq(recipe.userId, userId)));
    return existing.id;
  }
  const kept: Kept = new Map();
  if (existing) {
    for (const l of await linesOf(db, [existing.id])) {
      kept.set(normaliseName(l.sourceText), { grams: l.grams, ingredientId: l.ingredientId });
    }
  }
  // The work-out runs before any write, so a failure leaves the saved recipe as it was.
  const worked = await workOut(db, userId, ingredientText, services, kept);
  return db.transaction(async (tx) => {
    const now = new Date();
    let recipeId: string;
    if (existing) {
      recipeId = existing.id;
      await tx
        .update(recipe)
        .set({ name, portions, ingredientText, notes, updatedAt: now })
        .where(and(eq(recipe.id, recipeId), eq(recipe.userId, userId)));
      await tx.delete(recipeLine).where(eq(recipeLine.recipeId, recipeId));
    } else {
      const [created] = await tx
        .insert(recipe)
        .values({ userId, name, portions, ingredientText, notes })
        .returning({ id: recipe.id });
      recipeId = created.id;
    }
    await tx.insert(recipeLine).values(
      worked.map((w, position) => ({
        recipeId,
        position,
        sourceText: w.text,
        name: w.name,
        state: w.state,
        quantity: w.quantity,
        unit: w.unit,
        grams: w.grams,
        ingredientId: w.ingredient?.id ?? null,
      })),
    );
    return recipeId;
  });
}

export async function getRecipe(db: Db, userId: string, id: string): Promise<RecipeView> {
  const row = await ownedRecipe(db, userId, id);
  const [view] = await viewsOf(db, userId, [row]);
  return view;
}

export type RecipeOrder = 'edited' | 'logged';

/**
 * The owner's meals. `edited` (the Meals tab) puts the newest edited first. `logged` (Log a saved
 * meal on Today) puts the most recently logged first, then meals never logged, newest edited first.
 */
export async function listRecipes(
  db: Db,
  userId: string,
  order: RecipeOrder = 'edited',
): Promise<{ id: string; name: string; perPortionKcal: number; hasEstimate: boolean }[]> {
  let rows: RecipeRow[];
  if (order === 'logged') {
    const last = db
      .select({ recipeId: foodLog.recipeId, at: max(foodLog.loggedAt).as('last_logged_at') })
      .from(foodLog)
      .where(and(eq(foodLog.userId, userId), isNotNull(foodLog.recipeId)))
      .groupBy(foodLog.recipeId)
      .as('last_logged');
    const joined = await db
      .select({ row: recipe })
      .from(recipe)
      .leftJoin(last, eq(last.recipeId, recipe.id))
      .where(eq(recipe.userId, userId))
      .orderBy(sql`${last.at} desc nulls last`, desc(recipe.updatedAt));
    rows = joined.map((j) => j.row);
  } else {
    rows = await db.select().from(recipe).where(eq(recipe.userId, userId)).orderBy(desc(recipe.updatedAt));
  }
  const views = await viewsOf(db, userId, rows);
  return views.map((v) => ({
    id: v.id,
    name: v.name,
    perPortionKcal: v.perPortion.kcal,
    hasEstimate: v.estimated.length > 0,
  }));
}

export async function duplicateRecipe(db: Db, userId: string, id: string): Promise<string> {
  const source = await ownedRecipe(db, userId, id);
  const lines = await linesOf(db, [source.id]);
  const name = source.name.slice(0, MAX_NAME - COPY_SUFFIX.length).trimEnd() + COPY_SUFFIX;
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(recipe)
      .values({
        userId,
        name,
        portions: source.portions,
        ingredientText: source.ingredientText,
        notes: source.notes,
      })
      .returning({ id: recipe.id });
    if (lines.length > 0) {
      await tx.insert(recipeLine).values(
        lines.map((l) => ({
          recipeId: created.id,
          position: l.position,
          sourceText: l.sourceText,
          name: l.name,
          state: l.state,
          quantity: l.quantity,
          unit: l.unit,
          grams: l.grams,
          ingredientId: l.ingredientId,
        })),
      );
    }
    return created.id;
  });
}

export async function deleteRecipe(db: Db, userId: string, id: string): Promise<void> {
  const row = await ownedRecipe(db, userId, id);
  await db.delete(recipe).where(and(eq(recipe.id, row.id), eq(recipe.userId, userId)));
}

/** Name and per-portion nutrition of the owner's recipes, keyed by id. Ids that are not theirs are left out. */
export async function recipeNutrition(
  db: Db,
  userId: string,
  recipeIds: string[],
): Promise<Map<string, { name: string; perPortion: Nutrition; hasEstimate: boolean }>> {
  const out = new Map<string, { name: string; perPortion: Nutrition; hasEstimate: boolean }>();
  if (recipeIds.length === 0) return out;
  const rows = await db
    .select()
    .from(recipe)
    .where(and(eq(recipe.userId, userId), inArray(recipe.id, [...new Set(recipeIds)])));
  for (const v of await viewsOf(db, userId, rows)) {
    out.set(v.id, {
      name: v.name,
      perPortion: v.perPortion,
      hasEstimate: v.estimated.length > 0 || v.needsFixing.length > 0,
    });
  }
  return out;
}

/** Saved meals as the suggester sees them. `needsFixing` counts lines with no figures yet. */
export async function listMealOptions(
  db: Db,
  userId: string,
): Promise<{ id: string; name: string; perPortion: Nutrition; needsFixing: number }[]> {
  const rows = await db.select().from(recipe).where(eq(recipe.userId, userId)).orderBy(asc(recipe.name), asc(recipe.id));
  const views = await viewsOf(db, userId, rows);
  return views.map((v) => ({ id: v.id, name: v.name, perPortion: v.perPortion, needsFixing: v.needsFixing.length }));
}
