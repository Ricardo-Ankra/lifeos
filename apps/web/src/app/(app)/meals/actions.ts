'use server';

import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { initialEntryState, type EntryState } from '@/components/entry-state';
import { logUnexpected, NotFoundError, ValidationError } from '@/server/errors';
import { searchFoods, type FoodChoice, type LabelInput, type MatchChoice } from '@/server/ingredients';
import { MealAiUnavailableError } from '@/server/meal-ai';
import { getMealServices } from '@/server/meal-services';
import {
  deleteRecipe,
  duplicateRecipe,
  labelLine,
  matchLine,
  removeLine,
  saveRecipe,
  setLineGrams,
} from '@/server/recipes';
import { readValues, required, revalidateScreens } from '../form-fields';

const RECIPE_FIELDS = ['id', 'name', 'portions', 'text', 'notes'] as const;
const AI_UNAVAILABLE = "Couldn't work that out right now. Your text is kept, so try again in a moment.";
const CHANGED = 'That meal changed. Refresh and try again.';
const TRY_AGAIN = "Couldn't do that right now. Try again in a moment.";

export async function saveRecipeAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, RECIPE_FIELDS);
  let id: string;
  try {
    id = await saveRecipe(
      getDb(),
      userId,
      values.id === '' ? null : values.id,
      { name: values.name, portions: required(values.portions), text: values.text, notes: values.notes },
      getMealServices(),
    );
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields, values, saved: previous.saved };
    if (err instanceof MealAiUnavailableError) {
      return { errors: { form: AI_UNAVAILABLE }, values, saved: previous.saved };
    }
    if (err instanceof NotFoundError) return { errors: { form: CHANGED }, values, saved: previous.saved };
    // Anything else (a dropped connection, say) still keeps the form and its text.
    logUnexpected('Saving a meal', err);
    return { errors: { form: AI_UNAVAILABLE }, values, saved: previous.saved };
  }
  revalidateScreens();
  redirect(`/meals/${id}`);
}

/** Runs one line change; a bad value or a vanished meal comes back as state for the panel. */
async function lineChange(change: (userId: string) => Promise<void>): Promise<EntryState> {
  const { userId } = await requireOwner();
  try {
    await change(userId);
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields, values: null, saved: 0 };
    if (err instanceof NotFoundError) return { errors: { form: CHANGED }, values: null, saved: 0 };
    logUnexpected('Line change', err);
    return { errors: { form: TRY_AGAIN }, values: null, saved: 0 };
  }
  revalidateScreens();
  return initialEntryState;
}

export async function setLineGramsAction(lineId: string, grams: number): Promise<EntryState> {
  return lineChange((userId) => setLineGrams(getDb(), userId, lineId, grams));
}

export async function matchLineAction(lineId: string, choice: MatchChoice): Promise<EntryState> {
  return lineChange((userId) => matchLine(getDb(), userId, lineId, choice, getMealServices()));
}

export async function labelLineAction(lineId: string, input: LabelInput): Promise<EntryState> {
  return lineChange((userId) => labelLine(getDb(), userId, lineId, input));
}

export async function removeLineAction(lineId: string): Promise<EntryState> {
  return lineChange((userId) => removeLine(getDb(), userId, lineId));
}

export async function duplicateRecipeAction(form: FormData): Promise<void> {
  const { userId } = await requireOwner();
  const { id } = readValues(form, ['id']);
  let copyId: string;
  try {
    copyId = await duplicateRecipe(getDb(), userId, id);
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ValidationError) redirect('/meals');
    throw err;
  }
  revalidateScreens();
  redirect(`/meals/${copyId}`);
}

export async function deleteRecipeAction(form: FormData): Promise<void> {
  const { userId } = await requireOwner();
  const { id } = readValues(form, ['id']);
  try {
    await deleteRecipe(getDb(), userId, id);
  } catch (err) {
    // Already gone (for example a double tap): nothing left to delete.
    if (!(err instanceof NotFoundError)) throw err;
  }
  revalidateScreens();
  redirect('/meals');
}

export async function searchFoodsAction(query: string): Promise<FoodChoice[]> {
  const { userId } = await requireOwner();
  const q = typeof query === 'string' ? query.trim() : '';
  if (q.length < 2 || q.length > 60) return [];
  return searchFoods(getDb(), userId, q, getMealServices());
}
