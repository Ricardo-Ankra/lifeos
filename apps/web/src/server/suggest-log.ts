import { z } from 'zod';
import type { Db } from '@/db/client';
import type { IngredientKind, IngredientState, NutritionSource } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { cleanFibre } from '@/domain/fibre';
import { per100gProblem, type Per100g } from '@/domain/nutrition';
import { NotFoundError, ValidationError } from './errors';
import { deleteFoodEntry, logRecipe, logTyped, STALE_MESSAGE, type TypedLineInput } from './food-log';
import { createIngredient } from './ingredients';
import { replacePlanItems, restoreReplacedPlanItem } from './plan-log';

export type SavedLine = { ingredientId: string; name: string; grams: number };
export type NewLine = {
  ingredientId: null;
  name: string;
  state: IngredientState;
  kind: IngredientKind;
  grams: number;
  per100g: Per100g;
  source: NutritionSource;
  usdaFdcId: number | null;
};
export type MixLine = SavedLine | NewLine;

export type SuggestionPick =
  | { kind: 'meal'; recipeId: string; portions: number }
  | { kind: 'mix'; name: string; lines: MixLine[] };

const gramsSchema = z.number().finite().gt(0).max(5000);
/** Names are cut to 200 characters, as logTyped and workOutLines cut them, so three long-named foods still log. Only an absurd body is refused. */
const nameSchema = z
  .string()
  .min(1)
  .max(2000)
  .transform((s) => s.slice(0, 200));
const per100gSchema = z.object({
  kcal: z.number().finite(),
  proteinG: z.number().finite(),
  carbsG: z.number().finite(),
  fatG: z.number().finite(),
  // Left out by an older page, or out of range: not known, and never a reason to refuse the line.
  fibreG: z
    .unknown()
    .optional()
    .transform((g) => cleanFibre(g)),
});
const lineSchema = z.union([
  z.object({ ingredientId: z.uuid(), name: nameSchema, grams: gramsSchema }),
  z.object({
    ingredientId: z.null(),
    name: nameSchema,
    state: z.enum(['raw', 'cooked', 'na']),
    kind: z.enum(['generic', 'packaged']),
    grams: gramsSchema,
    per100g: per100gSchema,
    source: z.enum(['usda', 'estimate', 'label', 'product']),
    usdaFdcId: z.number().int().nullable(),
  }),
]);

/** What the client may send to log a suggestion. Checked at the action boundary, so a bad body is refused before anything runs. */
export const suggestionInputSchema = z.object({
  pick: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('meal'), recipeId: z.uuid(), portions: z.number().finite().gt(0).max(100) }),
    z.object({ kind: z.literal('mix'), name: nameSchema, lines: z.array(lineSchema).min(1).max(40) }),
  ]),
  insteadOf: z.uuid().nullable(),
});

/** "A", "A and B", "A, B and C". */
export function mixName(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export const MEAL_GONE = 'That meal is gone. Suggest again.';
export const FOOD_GONE = 'That food is gone. Suggest again.';
const UNUSABLE_LINE = 'That suggestion has figures that cannot be right. Suggest again.';

/**
 * Logs a suggestion for the current log day, in place of the planned meal `insteadOf` when
 * given. One transaction: any failure leaves the plan as it was.
 */
export async function logSuggestion(
  db: Db,
  userId: string,
  input: { pick: SuggestionPick; insteadOf: string | null },
  now: Date,
): Promise<{ id: string; day: Day; name: string; kcal: number; replaced: string | null }> {
  const { pick, insteadOf } = input;
  return db.transaction(async (tx) => {
    await replacePlanItems(tx, userId, insteadOf ? [insteadOf] : [], logDayFor(now));
    let logged: { id: string; day: Day; name: string; kcal: number };
    if (pick.kind === 'meal') {
      try {
        logged = await logRecipe(tx, userId, { recipeId: pick.recipeId, portions: pick.portions }, now);
      } catch (err) {
        if (err instanceof NotFoundError) throw new ValidationError({ form: MEAL_GONE });
        throw err;
      }
    } else {
      const lines: TypedLineInput[] = [];
      for (const line of pick.lines) {
        if (line.ingredientId !== null) {
          lines.push({ name: line.name, grams: line.grams, ingredientId: line.ingredientId });
          continue;
        }
        if (per100gProblem(line.per100g) !== null) throw new ValidationError({ form: UNUSABLE_LINE });
        const made = await createIngredient(tx, userId, {
          name: line.name,
          state: line.state,
          kind: line.kind,
          per100g: line.per100g,
          source: line.source,
          usdaFdcId: line.usdaFdcId,
        });
        lines.push({ name: line.name, grams: line.grams, ingredientId: made.id });
      }
      try {
        logged = await logTyped(tx, userId, { text: pick.name, lines }, now);
      } catch (err) {
        // A saved food deleted while the panel was open: there is nothing to work out again here.
        if (err instanceof ValidationError && err.fields.form === STALE_MESSAGE) throw new ValidationError({ form: FOOD_GONE });
        throw err;
      }
    }
    return { ...logged, replaced: insteadOf };
  });
}

/**
 * Removes the logged suggestion and puts back the meal it replaced. An entry that is already
 * gone is fine, and then nothing is restored: a repeated undo must not undo a later change.
 */
export async function undoSuggestion(
  db: Db,
  userId: string,
  input: { logId: string; replaced: string | null },
): Promise<void> {
  await db.transaction(async (tx) => {
    try {
      await deleteFoodEntry(tx, userId, input.logId);
    } catch (err) {
      if (err instanceof NotFoundError) return;
      throw err;
    }
    if (input.replaced) await restoreReplacedPlanItem(tx, userId, input.replaced);
  });
}
