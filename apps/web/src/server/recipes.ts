import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { recipe, recipeLine, type IngredientState, type NutritionSource } from '@/db/schema';
import { addUp, divide, forGrams, normaliseName, type Nutrition } from '@/domain/nutrition';
import { NotFoundError, ValidationError } from './errors';
import {
  applyLabel,
  applyMatch,
  deleteIfUnused,
  getIngredients,
  per100gOf,
  type IngredientRow,
  type LabelInput,
  type LineTarget,
  type MatchChoice,
} from './ingredients';
import type { MealServices } from './meal-services';
import { checkId } from './schemas';
import { workOut, type Kept } from './work-out';

export { NotFoundError, ValidationError } from './errors';

export type RecipeInput = { name: string; portions: number; text: string; notes?: string };

export type LineView = {
  id: string;
  sourceText: string;
  name: string;
  state: IngredientState;
  grams: number | null;
  ingredient: { id: string; name: string; source: NutritionSource } | null;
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
const MAX_GRAMS = 5000;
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

async function ownedLine(db: Db, userId: string, lineId: string): Promise<{ line: LineRow; recipe: RecipeRow }> {
  checkId(lineId, 'Line');
  const [row] = await db
    .select({ line: recipeLine, recipe })
    .from(recipeLine)
    .innerJoin(recipe, eq(recipe.id, recipeLine.recipeId))
    .where(and(eq(recipeLine.id, lineId), eq(recipe.userId, userId)));
  if (!row) throw new NotFoundError('Line');
  return row;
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
      ingredient: ing ? { id: ing.id, name: ing.name, source: ing.source } : null,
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
    needsFixing: lineViews.filter((l) => l.nutrition === null).map((l) => l.name),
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

async function touch(db: Db, recipeId: string): Promise<void> {
  await db.update(recipe).set({ updatedAt: new Date() }).where(eq(recipe.id, recipeId));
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
  const kept: Kept = new Map();
  if (existing) {
    for (const l of await linesOf(db, [existing.id])) {
      kept.set(normaliseName(l.sourceText), { grams: l.grams, ingredientId: l.ingredientId });
    }
  }
  // The work-out runs before any write, so a failure leaves the saved recipe as it was.
  const worked = await workOut(db, userId, input.text, services, kept);
  const ingredientText = input.text.trim();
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

export async function listRecipes(
  db: Db,
  userId: string,
): Promise<{ id: string; name: string; perPortionKcal: number; hasEstimate: boolean }[]> {
  const rows = await db.select().from(recipe).where(eq(recipe.userId, userId)).orderBy(desc(recipe.updatedAt));
  const views = await viewsOf(db, userId, rows);
  return views.map((v) => ({
    id: v.id,
    name: v.name,
    perPortionKcal: v.perPortion.kcal,
    hasEstimate: v.estimated.length > 0,
  }));
}

export async function setLineGrams(db: Db, userId: string, lineId: string, grams: number): Promise<void> {
  const { line } = await ownedLine(db, userId, lineId);
  if (!(Number.isFinite(grams) && grams > 0 && grams <= MAX_GRAMS)) {
    throw new ValidationError({ grams: 'Enter grams above 0, up to 5,000.' });
  }
  await db.update(recipeLine).set({ grams }).where(eq(recipeLine.id, line.id));
  await touch(db, line.recipeId);
}

function targetOf(line: LineRow): LineTarget {
  return { ingredientId: line.ingredientId, name: line.name, state: line.state };
}

export async function matchLine(
  db: Db,
  userId: string,
  lineId: string,
  choice: MatchChoice,
  services: MealServices,
): Promise<void> {
  const { line } = await ownedLine(db, userId, lineId);
  const newId = await applyMatch(db, userId, targetOf(line), choice, services);
  await db.update(recipeLine).set({ ingredientId: newId }).where(eq(recipeLine.id, line.id));
  await touch(db, line.recipeId);
  if (line.ingredientId && line.ingredientId !== newId) await deleteIfUnused(db, userId, line.ingredientId);
}

export async function labelLine(db: Db, userId: string, lineId: string, input: LabelInput): Promise<void> {
  const { line } = await ownedLine(db, userId, lineId);
  const newId = await applyLabel(db, userId, targetOf(line), input);
  await db.update(recipeLine).set({ ingredientId: newId }).where(eq(recipeLine.id, line.id));
  await touch(db, line.recipeId);
}

/** Removes the first occurrence of `fragment` and one adjacent comma or line break. */
function withoutFragment(text: string, fragment: string): string {
  const at = text.indexOf(fragment);
  if (at < 0 || fragment.length === 0) return text;
  const before = text.slice(0, at);
  const after = text.slice(at + fragment.length);
  const trailing = after.match(/^[ \t]*(,|\r?\n)[ \t]*/);
  if (trailing) return before + after.slice(trailing[0].length);
  const leading = before.match(/(,|\r?\n)[ \t]*$/);
  if (leading) return before.slice(0, before.length - leading[0].length) + after;
  return before + after;
}

export async function removeLine(db: Db, userId: string, lineId: string): Promise<void> {
  const { line, recipe: owner } = await ownedLine(db, userId, lineId);
  await db.transaction(async (tx) => {
    await tx.delete(recipeLine).where(eq(recipeLine.id, line.id));
    await tx
      .update(recipe)
      .set({ ingredientText: withoutFragment(owner.ingredientText, line.sourceText).trim(), updatedAt: new Date() })
      .where(eq(recipe.id, owner.id));
  });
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
