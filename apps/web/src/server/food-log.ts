import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { foodLog, type NutritionSource } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { kjToKcal, type EnergyUnit } from '@/domain/energy';
import { addUp, forGrams, times } from '@/domain/nutrition';
import { NotFoundError, ValidationError, zodFields } from './errors';
import { checkLabel, checkServing, getIngredients, per100gOf, saveLabelFood, type LabelInput, type ServingInput } from './ingredients';
import { getRecipe } from './recipes';
import { checkDay, checkId, dayString, dayTooFarAhead, FUTURE_DAY_MESSAGE, macro } from './schemas';

export { NotFoundError, ValidationError } from './errors';

export type FoodInput = {
  name: string;
  value: number;
  unit: EnergyUnit;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  day?: Day;
};

const MAX_KCAL = 10_000;
const VALUE_MESSAGE = 'Enter an amount above 0, up to 10,000 kcal (or the kJ equivalent).';

const foodSchema = z.object({
  name: z
    .string({ error: 'Enter a name.' })
    .trim()
    .min(1, 'Enter a name.')
    .max(200, 'Keep the name to 200 characters.'),
  value: z.number({ error: VALUE_MESSAGE }).finite(VALUE_MESSAGE).gt(0, VALUE_MESSAGE),
  unit: z.enum(['kcal', 'kj'], { error: 'Choose kcal or kJ.' }),
  proteinG: macro('Protein').optional(),
  carbsG: macro('Carbs').optional(),
  fatG: macro('Fat').optional(),
  day: dayString.optional(),
});

function prepare(input: FoodInput, now: Date) {
  const result = foodSchema.safeParse(input);
  const fields: Record<string, string> = result.success ? {} : zodFields(result.error);
  const data = result.success ? result.data : null;
  // Cross-field checks run on the raw input too, so every problem is reported together.
  if (!fields.value && !fields.unit) {
    const kcal = input.unit === 'kj' ? kjToKcal(input.value) : input.value;
    if (kcal > MAX_KCAL) fields.value = VALUE_MESSAGE;
  }
  if (!fields.day && input.day && dayTooFarAhead(input.day, now)) {
    fields.day = FUTURE_DAY_MESSAGE;
  }
  if (Object.keys(fields).length > 0 || !data) throw new ValidationError(fields);
  return {
    name: data.name,
    kcal: data.unit === 'kj' ? kjToKcal(data.value) : data.value,
    enteredUnit: data.unit,
    enteredValue: data.value,
    proteinG: data.proteinG ?? null,
    carbsG: data.carbsG ?? null,
    fatG: data.fatG ?? null,
    day: data.day,
  };
}

export async function addFoodEntry(
  db: Db,
  userId: string,
  input: FoodInput,
  now: Date,
): Promise<{ id: string; day: Day; name: string; kcal: number }> {
  const { day: given, ...data } = prepare(input, now);
  const day = given ?? logDayFor(now);
  const [row] = await db
    .insert(foodLog)
    .values({ userId, day, loggedAt: now, source: 'manual', ...data })
    .returning({ id: foodLog.id, name: foodLog.name, kcal: foodLog.kcal });
  return { id: row.id, day, name: row.name, kcal: row.kcal };
}

export async function updateFoodEntry(
  db: Db,
  userId: string,
  id: string,
  input: FoodInput & { day: Day },
  now: Date = new Date(),
): Promise<void> {
  checkId(id, 'Food entry');
  const { day, ...data } = prepare(input, now);
  const rows = await db
    .update(foodLog)
    .set({ ...data, day, updatedAt: new Date() })
    .where(and(eq(foodLog.id, id), eq(foodLog.userId, userId)))
    .returning({ id: foodLog.id });
  if (rows.length === 0) throw new NotFoundError('Food entry');
}

export async function deleteFoodEntry(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Food entry');
  const rows = await db
    .delete(foodLog)
    .where(and(eq(foodLog.id, id), eq(foodLog.userId, userId)))
    .returning({ id: foodLog.id });
  if (rows.length === 0) throw new NotFoundError('Food entry');
}

export async function listFood(db: Db, userId: string, day: Day) {
  checkDay(day);
  return db
    .select()
    .from(foodLog)
    .where(and(eq(foodLog.userId, userId), eq(foodLog.day, day)))
    .orderBy(asc(foodLog.loggedAt));
}

export function estimateNote(items: { name: string; source: NutritionSource | null }[]): string | null {
  const estimated = items.filter((i) => i.source === 'estimate').map((i) => i.name);
  const missing = items.filter((i) => i.source === null).map((i) => i.name);
  const parts: string[] = [];
  if (estimated.length > 0) parts.push(`Estimated: ${estimated.join(', ')}.`);
  if (missing.length > 0) parts.push(`Not counted: ${missing.join(', ')}.`);
  return parts.length > 0 ? parts.join(' ') : null;
}

/** The day rules of addFoodEntry: default to the log day, valid date, no more than 7 days ahead. */
function resolveDay(given: Day | undefined, now: Date): Day {
  if (given === undefined) return logDayFor(now);
  const day = checkDay(given);
  if (dayTooFarAhead(day, now)) throw new ValidationError({ day: FUTURE_DAY_MESSAGE });
  return day;
}

/** What the edit form shows for a worked-out entry: kcal to one decimal, never 337.40000000000003. */
export const oneDecimal = (kcal: number) => Math.round(kcal * 10) / 10;

const PORTIONS_MESSAGE = 'Choose 0.1 to 10 portions.';
const TOO_BIG_RECIPE_MESSAGE = 'That is more than one entry can hold. Log fewer portions.';
const TOO_BIG_TYPED_MESSAGE = 'That is more than one entry can hold. Split it into smaller entries.';
const MAX_MACRO_G = 1000;

/** The food edit form cannot hold a total above these limits, so the loggers refuse it. */
const tooBigToEdit = (n: { kcal: number; proteinG: number; carbsG: number; fatG: number }) =>
  n.kcal > MAX_KCAL || n.proteinG > MAX_MACRO_G || n.carbsG > MAX_MACRO_G || n.fatG > MAX_MACRO_G;

export async function logRecipe(
  db: Db,
  userId: string,
  input: { recipeId: string; portions: number; day?: Day; planItemId?: string },
  now: Date,
): Promise<{ id: string; day: Day; name: string; kcal: number }> {
  const { portions } = input;
  const fields: Record<string, string> = {};
  if (!(Number.isFinite(portions) && portions >= 0.1 && portions <= 10 && Math.abs(portions * 10 - Math.round(portions * 10)) < 1e-9)) {
    fields.portions = PORTIONS_MESSAGE;
  }
  if (input.day !== undefined) {
    const parsed = dayString.safeParse(input.day);
    if (!parsed.success) fields.day = parsed.error.issues[0].message;
    else if (dayTooFarAhead(parsed.data, now)) fields.day = FUTURE_DAY_MESSAGE;
  }
  if (Object.keys(fields).length > 0) throw new ValidationError(fields);
  const recipe = await getRecipe(db, userId, input.recipeId);
  const day = input.day ?? logDayFor(now);
  const eaten = times(recipe.perPortion, portions);
  if (tooBigToEdit(eaten)) throw new ValidationError({ portions: TOO_BIG_RECIPE_MESSAGE });
  const name = (portions === 1 ? recipe.name : `${recipe.name}, ${String(portions)} portions`).slice(0, 200);
  const note = estimateNote([
    ...recipe.estimated.map((n) => ({ name: n, source: 'estimate' as const })),
    ...recipe.needsFixing.map((n) => ({ name: n, source: null })),
  ]);
  const [row] = await db
    .insert(foodLog)
    .values({
      userId,
      day,
      loggedAt: now,
      source: input.planItemId ? 'planned' : 'recipe',
      planItemId: input.planItemId ?? null,
      name,
      kcal: eaten.kcal,
      proteinG: eaten.proteinG,
      carbsG: eaten.carbsG,
      fatG: eaten.fatG,
      enteredUnit: 'kcal',
      enteredValue: oneDecimal(eaten.kcal),
      isEstimate: recipe.estimated.length > 0 || recipe.needsFixing.length > 0,
      sourceNote: note,
      recipeId: recipe.id,
    })
    .returning({ id: foodLog.id, name: foodLog.name, kcal: foodLog.kcal });
  return { id: row.id, day, name: row.name, kcal: row.kcal };
}

export type TypedLineInput = { name: string; grams: number; ingredientId: string; amountGuessed?: boolean };

const GRAMS_MESSAGE = 'Every line needs grams above 0, up to 5,000.';
const STALE_MESSAGE = 'Something changed. Work it out again.';

export async function logTyped(
  db: Db,
  userId: string,
  input: { text: string; lines: TypedLineInput[]; day?: Day },
  now: Date,
): Promise<{ id: string; day: Day; name: string; kcal: number }> {
  const text = input.text.trim();
  if (text.length === 0) throw new ValidationError({ text: 'Type what you ate.' });
  const { lines } = input;
  if (lines.length === 0) throw new ValidationError({ form: 'Nothing to log yet. Work it out first.' });
  if (lines.length > 40) throw new ValidationError({ form: 'Keep it to 40 ingredients.' });
  if (lines.some((l) => !(Number.isFinite(l.grams) && l.grams > 0 && l.grams <= 5000))) {
    throw new ValidationError({ form: GRAMS_MESSAGE });
  }
  const day = resolveDay(input.day, now);
  const ids = [...new Set(lines.map((l) => l.ingredientId))];
  if (!ids.every((id) => z.uuid().safeParse(id).success)) throw new ValidationError({ form: STALE_MESSAGE });
  const found = await getIngredients(db, userId, ids);
  const resolved = lines.map((l) => ({ line: l, row: found.get(l.ingredientId) }));
  if (resolved.some((r) => !r.row)) throw new ValidationError({ form: STALE_MESSAGE });
  const rows = resolved.flatMap((r) => (r.row ? [{ ...r.line, row: r.row }] : []));
  const total = addUp(rows.map((r) => forGrams(per100gOf(r.row), r.grams)));
  if (tooBigToEdit(total)) throw new ValidationError({ form: TOO_BIG_TYPED_MESSAGE });
  // A guessed amount makes the line an estimate, however good the food's own figures are.
  const items = rows.map((r) => ({ name: r.name, source: r.amountGuessed ? ('estimate' as const) : r.row.source }));
  const [entry] = await db
    .insert(foodLog)
    .values({
      userId,
      day,
      loggedAt: now,
      source: 'text',
      name: text.slice(0, 200),
      kcal: total.kcal,
      proteinG: total.proteinG,
      carbsG: total.carbsG,
      fatG: total.fatG,
      enteredUnit: 'kcal',
      enteredValue: oneDecimal(total.kcal),
      isEstimate: items.some((i) => i.source === 'estimate'),
      sourceNote: estimateNote(items),
    })
    .returning({ id: foodLog.id, name: foodLog.name, kcal: foodLog.kcal });
  return { id: entry.id, day, name: entry.name, kcal: entry.kcal };
}

/** Saves a food read off a pack, then logs an amount of it. The label's figures are checked and scaled to the grams eaten. */
export async function logLabel(
  db: Db,
  userId: string,
  input: { name: string; label: LabelInput; grams: number; day?: Day; serving?: ServingInput },
  now: Date,
): Promise<{ id: string; day: Day; name: string; kcal: number }> {
  const { grams } = input;
  if (!(Number.isFinite(grams) && grams > 0 && grams <= 5000)) {
    throw new ValidationError({ grams: 'Enter an amount above 0, up to 5,000 g.' });
  }
  const day = resolveDay(input.day, now);
  const eaten = forGrams(checkLabel(input.label), grams);
  const serving = input.serving ? checkServing(input.serving) : undefined;
  if (tooBigToEdit(eaten)) throw new ValidationError({ form: TOO_BIG_TYPED_MESSAGE });
  // Every check above runs before any write. The product is saved so it can be logged again.
  await saveLabelFood(db, userId, input.name, input.label, serving);
  const [entry] = await db
    .insert(foodLog)
    .values({
      userId,
      day,
      loggedAt: now,
      source: 'text',
      name: `${input.name.trim()}, ${Math.round(grams)} g`.slice(0, 200),
      kcal: eaten.kcal,
      proteinG: eaten.proteinG,
      carbsG: eaten.carbsG,
      fatG: eaten.fatG,
      enteredUnit: 'kcal',
      enteredValue: oneDecimal(eaten.kcal),
      isEstimate: false,
      sourceNote: null,
    })
    .returning({ id: foodLog.id, name: foodLog.name, kcal: foodLog.kcal });
  return { id: entry.id, day, name: entry.name, kcal: entry.kcal };
}
