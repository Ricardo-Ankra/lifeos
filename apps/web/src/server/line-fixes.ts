import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { recipe, recipeLine } from '@/db/schema';
import { normaliseName } from '@/domain/nutrition';
import { NotFoundError, ValidationError } from './errors';
import {
  applyLabel,
  applyMatch,
  deleteIfUnused,
  getIngredients,
  madeFromLine,
  type LabelInput,
  type LineTarget,
  type MatchChoice,
} from './ingredients';
import type { MealServices } from './meal-services';
import { checkId } from './schemas';

/** Fixes to one line of a saved meal: its grams, its food, label values, or removing it. */

const MAX_GRAMS = 5000;

type LineRow = typeof recipeLine.$inferSelect;
type RecipeRow = typeof recipe.$inferSelect;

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

async function touch(db: Db, recipeId: string): Promise<void> {
  await db.update(recipe).set({ updatedAt: new Date() }).where(eq(recipe.id, recipeId));
}

/** The line as a fix sees it. A name the parser left blank falls back to the line's text. */
function targetOf(line: LineRow): LineTarget {
  const name = normaliseName(line.name) ? line.name : line.sourceText;
  return { ingredientId: line.ingredientId, name, state: line.state };
}

export async function setLineGrams(db: Db, userId: string, lineId: string, grams: number): Promise<void> {
  const { line } = await ownedLine(db, userId, lineId);
  if (!(Number.isFinite(grams) && grams > 0 && grams <= MAX_GRAMS)) {
    throw new ValidationError({ grams: 'Enter grams above 0, up to 5,000.' });
  }
  await db.update(recipeLine).set({ grams }).where(eq(recipeLine.id, line.id));
  await touch(db, line.recipeId);
}

export async function matchLine(
  db: Db,
  userId: string,
  lineId: string,
  choice: MatchChoice,
  services: MealServices,
): Promise<void> {
  const { line } = await ownedLine(db, userId, lineId);
  const target = targetOf(line);
  const old = line.ingredientId ? (await getIngredients(db, userId, [line.ingredientId])).get(line.ingredientId) : undefined;
  const newId = await applyMatch(db, userId, target, choice, services);
  await db.update(recipeLine).set({ ingredientId: newId }).where(eq(recipeLine.id, line.id));
  await touch(db, line.recipeId);
  // Only an ingredient made from this line was made wrongly; a saved one it was matched to stays.
  if (old && old.id !== newId && madeFromLine(old, target)) await deleteIfUnused(db, userId, old.id);
}

export async function labelLine(db: Db, userId: string, lineId: string, input: LabelInput): Promise<void> {
  const { line } = await ownedLine(db, userId, lineId);
  const newId = await applyLabel(db, userId, targetOf(line), input);
  await db.update(recipeLine).set({ ingredientId: newId }).where(eq(recipeLine.id, line.id));
  await touch(db, line.recipeId);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Removes the first whole item equal to `fragment`, with one adjacent comma or line break.
 * An item sits between separators (comma, line break, or the start or end of the text),
 * so "salt" never eats part of "salt and pepper".
 */
export function withoutFragment(text: string, fragment: string): string {
  const item = fragment.trim();
  if (item.length === 0) return text;
  const found = new RegExp(`(^|,|\\n)([ \\t]*)${escapeRegExp(item)}[ \\t]*(?=,|\\r?\\n|$)`).exec(text);
  if (!found) return text;
  const before = text.slice(0, found.index + found[1].length + found[2].length);
  const after = text.slice(found.index + found[0].length);
  const trailing = after.match(/^(,|\r?\n)[ \t]*/);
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
