import { and, asc, eq, ne, notExists, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  ingredient,
  recipe,
  recipeLine,
  type IngredientState,
  type NutritionSource,
} from '@/db/schema';
import { sameAsShown } from '@/domain/fibre';
import { normaliseName, type Per100g } from '@/domain/nutrition';
import { NotFoundError, ValidationError } from './errors';
import {
  checkLabel,
  checkServing,
  per100gOf,
  type IngredientRow,
  type LabelInput,
  type ServingInput,
} from './ingredients';
import { checkId } from './schemas';

export type FoodView = {
  id: string;
  name: string;
  state: IngredientState;
  source: NutritionSource;
  per100g: Per100g;
  servingG: number | null;
  servingName: string | null;
};

export type FoodEdit = { name: string; label: LabelInput; serving: ServingInput };

/** The form shows kJ as whole numbers, so a kcal figure within this of the stored one is unchanged. */
const KCAL_TOLERANCE = 0.5;
/** The form shows macros to one decimal place. */
const MACRO_TOLERANCE = 0.051;

function viewOf(row: IngredientRow): FoodView {
  return {
    id: row.id,
    name: row.name,
    state: row.state,
    source: row.source,
    per100g: per100gOf(row),
    servingG: row.servingG,
    servingName: row.servingName,
  };
}

async function ownedFood(db: Db, userId: string, id: string): Promise<IngredientRow> {
  checkId(id, 'Food');
  const [row] = await db
    .select()
    .from(ingredient)
    .where(and(eq(ingredient.id, id), eq(ingredient.userId, userId)));
  if (!row) throw new NotFoundError('Food');
  return row;
}

export async function listFoods(db: Db, userId: string): Promise<FoodView[]> {
  const rows = await db
    .select()
    .from(ingredient)
    .where(eq(ingredient.userId, userId))
    .orderBy(asc(ingredient.normName), asc(ingredient.id));
  return rows.map(viewOf);
}

export async function getFood(db: Db, userId: string, id: string): Promise<FoodView> {
  return viewOf(await ownedFood(db, userId, id));
}

function figuresChanged(stored: Per100g, next: Per100g): boolean {
  return (
    Math.abs(stored.kcal - next.kcal) > KCAL_TOLERANCE ||
    Math.abs(stored.proteinG - next.proteinG) > MACRO_TOLERANCE ||
    Math.abs(stored.carbsG - next.carbsG) > MACRO_TOLERANCE ||
    Math.abs(stored.fatG - next.fatG) > MACRO_TOLERANCE
  );
}

/**
 * What a save writes for fibre: nothing for an untouched box, or for a form that had none. Clearing
 * a figure also marks the food as looked up, so the morning job does not put the figure back.
 */
function fibreEdit(stored: number | null, typed: number | null | undefined): { fibreG?: number | null; fibreCheckedAt?: Date } {
  if (typed === undefined) return {};
  if (typed === null) return stored === null ? {} : { fibreG: null, fibreCheckedAt: new Date() };
  return sameAsShown(stored, typed) ? {} : { fibreG: typed };
}

function problemsOf(fn: () => unknown): Record<string, string> {
  try {
    fn();
    return {};
  } catch (err) {
    if (err instanceof ValidationError) return err.fields;
    throw err;
  }
}

export async function updateFood(db: Db, userId: string, id: string, edit: FoodEdit): Promise<void> {
  const current = await ownedFood(db, userId, id);
  const name = typeof edit.name === 'string' ? edit.name.trim() : '';
  const fields: Record<string, string> = {};
  if (name.length < 1 || name.length > 200) fields.name = 'Enter a name.';
  let per100g: Per100g | null = null;
  let serving: ServingInput | null = null;
  Object.assign(fields, problemsOf(() => (per100g = checkLabel(edit.label))));
  Object.assign(fields, problemsOf(() => (serving = checkServing(edit.serving))));
  if (!fields.name) {
    const [clash] = await db
      .select({ id: ingredient.id })
      .from(ingredient)
      .where(
        and(
          eq(ingredient.userId, userId),
          eq(ingredient.normName, normaliseName(name)),
          eq(ingredient.state, current.state),
          ne(ingredient.id, current.id),
        ),
      );
    if (clash) fields.name = `You already have a food called ${name}.`;
  }
  if (Object.keys(fields).length > 0 || per100g === null || serving === null) throw new ValidationError(fields);
  const checked: Per100g = per100g;
  const checkedServing: ServingInput = serving;

  // Fibre alone never changes where the food's figures come from.
  const { fibreG: _, ...macros } = checked;
  const figures = figuresChanged(per100gOf(current), checked)
    ? {
        ...macros,
        source: 'label' as const,
        kind: 'packaged' as const,
        usdaFdcId: null,
        ...(current.source === 'label' ? {} : { fibreCheckedAt: null }),
      }
    : {};
  try {
    await db
      .update(ingredient)
      .set({
        ...figures,
        ...fibreEdit(current.fibreG, edit.label.fibreG),
        name,
        normName: normaliseName(name),
        servingG: checkedServing.servingG,
        servingName: checkedServing.servingName,
        updatedAt: new Date(),
      })
      .where(and(eq(ingredient.id, current.id), eq(ingredient.userId, userId)));
  } catch (err) {
    // A clash that appeared after the check above is caught by the unique index.
    if (isUniqueViolation(err)) throw new ValidationError({ name: `You already have a food called ${name}.` });
    throw err;
  }
}

function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === '23505') return true;
  }
  return false;
}

/** Names of the owner's meals with a line on this food, A to Z, each once. */
export async function foodUsedIn(db: Db, userId: string, id: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ name: recipe.name })
    .from(recipeLine)
    .innerJoin(recipe, eq(recipe.id, recipeLine.recipeId))
    .where(and(eq(recipeLine.ingredientId, id), eq(recipe.userId, userId)))
    .orderBy(asc(recipe.name));
  return rows.map((r) => r.name);
}

const SHOWN_MEALS = 3;

export function usedInMessage(names: string[]): string {
  const shown = names.slice(0, SHOWN_MEALS);
  const more = names.length - shown.length;
  let list: string;
  if (more > 0) list = `${shown.join(', ')} and ${more} more`;
  else if (shown.length > 1) list = `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
  else list = shown[0] ?? '';
  return `Used in ${list}. Remove it from ${names.length === 1 ? 'that meal' : 'those meals'} first.`;
}

export async function deleteFood(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Food');
  if (await deleteUnused(db, userId, id)) return;
  await ownedFood(db, userId, id);
  const usedIn = await foodUsedIn(db, userId, id);
  // A meal stopped using the food since the delete ran, so try once more.
  if (usedIn.length === 0 && (await deleteUnused(db, userId, id))) return;
  throw new ValidationError({ form: usedInMessage(usedIn) });
}

/** Deletes the food unless a meal line uses it. True when a row went. */
async function deleteUnused(db: Db, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(ingredient)
    .where(
      and(
        eq(ingredient.id, id),
        eq(ingredient.userId, userId),
        notExists(db.select({ one: sql`1` }).from(recipeLine).where(eq(recipeLine.ingredientId, ingredient.id))),
      ),
    )
    .returning({ id: ingredient.id });
  return deleted.length > 0;
}
