'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { initialEntryState, UNDO_FAILED, type EntryState } from '@/components/entry-state';
import type { NutritionSource } from '@/db/schema';
import type { Per100g } from '@/domain/nutrition';
import { logUnexpected, NotFoundError, ValidationError } from '@/server/errors';
import {
  addFoodEntry,
  deleteFoodEntry,
  logLabel,
  logRecipe,
  logTyped,
  updateFoodEntry,
  updateFoodLines,
  type LineEdit,
  type TypedLineInput,
} from '@/server/food-log';
import { applyLabel, applyMatch, getIngredients, per100gOf, type LabelInput, type LineTarget, type MatchChoice, type ServingInput } from '@/server/ingredients';
import { MealAiUnavailableError } from '@/server/meal-ai';
import { getMealServices } from '@/server/meal-services';
import { NothingInPhotoError, workOutPhoto, type PhotoResult } from '@/server/photo';
import { getProfile } from '@/server/profile';
import { addWorkout, deleteWorkout, updateWorkout } from '@/server/workouts';
import { workOut, type WorkedLine } from '@/server/work-out';
import { photoFromForm } from '../photo-form';
import { boxed, failed, optional, readValues, required, revalidateScreens, succeeded } from '../form-fields';

const FOOD_FIELDS = ['name', 'value', 'proteinG', 'carbsG', 'fatG', 'fibreG', 'day'] as const;
const RECIPE_FIELDS = ['recipeId', 'portions', 'day'] as const;
const AI_UNAVAILABLE = "Couldn't work that out right now. Your text is kept, so try again in a moment.";
const PHOTO_AI_UNAVAILABLE = "Couldn't work that out right now. Try again in a moment.";
const PHOTO_NOTHING_SEEN = "Couldn't see any food or a label in that photo. Try again closer, or type what you ate.";
const PHOTO_BAD_UPLOAD = "Couldn't use that photo. Try taking it again from the camera.";
const TRY_AGAIN = "Couldn't do that right now. Try again in a moment.";
const WORKOUT_FIELDS = ['activity', 'name', 'kcal', 'minutes', 'day'] as const;

async function foodInput(userId: string, values: Record<string, string>, form: FormData) {
  const { energyUnit } = await getProfile(getDb(), userId);
  return {
    name: values.name,
    value: required(values.value),
    unit: energyUnit,
    proteinG: optional(values.proteinG),
    carbsG: optional(values.carbsG),
    fatG: optional(values.fatG),
    fibreG: boxed(form, 'fibreG'),
  };
}

function workoutInput(values: Record<string, string>) {
  return {
    activity: values.activity || undefined,
    name: values.name,
    kcal: optional(values.kcal),
    minutes: required(values.minutes),
  };
}

export async function addFood(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, FOOD_FIELDS);
  let entry: { id: string; day: string; name: string; kcal: number };
  try {
    const input = await foodInput(userId, values, form);
    entry = await addFoodEntry(getDb(), userId, { ...input, day: values.day || undefined }, new Date());
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous, { id: entry.id, day: entry.day, name: entry.name, kcal: entry.kcal });
}

export async function updateFood(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, [...FOOD_FIELDS, 'id']);
  try {
    const input = await foodInput(userId, values, form);
    await updateFoodEntry(getDb(), userId, values.id, { ...input, day: values.day }, new Date());
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous);
}

export type LinesResult = { ok: true } | { errors: Record<string, string> };

/** Saves new amounts for the foods in a worked-out entry, which works its total out again. */
export async function updateFoodLinesAction(input: { id: string; name: string; day: string; lines: LineEdit[] }): Promise<LinesResult> {
  const { userId } = await requireOwner();
  try {
    await updateFoodLines(getDb(), userId, input.id, input, new Date());
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields };
    if (err instanceof NotFoundError) return { errors: { form: 'That entry no longer exists.' } };
    logUnexpected('Changing amounts in a food entry', err);
    return { errors: { form: TRY_AGAIN } };
  }
  revalidateScreens();
  return { ok: true };
}

export async function deleteFood(form: FormData): Promise<void> {
  const { userId } = await requireOwner();
  const { id } = readValues(form, ['id']);
  try {
    await deleteFoodEntry(getDb(), userId, id);
  } catch (err) {
    // Already gone (for example a double tap): nothing left to delete.
    if (!(err instanceof NotFoundError)) throw err;
  }
  revalidateScreens();
}

export async function addWorkoutEntry(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, WORKOUT_FIELDS);
  try {
    await addWorkout(getDb(), userId, { ...workoutInput(values), day: values.day || undefined }, new Date());
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function updateWorkoutEntry(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, [...WORKOUT_FIELDS, 'id']);
  try {
    await updateWorkout(getDb(), userId, values.id, { ...workoutInput(values), day: values.day }, new Date());
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function deleteWorkoutEntry(form: FormData): Promise<void> {
  const { userId } = await requireOwner();
  const { id } = readValues(form, ['id']);
  try {
    await deleteWorkout(getDb(), userId, id);
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
  }
  revalidateScreens();
}

export async function logRecipeAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, RECIPE_FIELDS);
  // A filter that matches nothing leaves no meal to send.
  if (values.recipeId === '') return { errors: { form: 'Choose a meal.' }, values, saved: previous.saved };
  let entry: { id: string; day: string; name: string; kcal: number };
  try {
    entry = await logRecipe(
      getDb(),
      userId,
      { recipeId: values.recipeId, portions: required(values.portions), day: values.day || undefined },
      new Date(),
    );
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous, { id: entry.id, day: entry.day, name: entry.name, kcal: entry.kcal });
}

/** Works typed food out into lines. The typed text always stays in the field, so errors carry no values. */
export async function workOutTypedAction(text: string): Promise<{ lines: WorkedLine[] } | { error: string; field?: 'text' }> {
  const { userId } = await requireOwner();
  try {
    const typed = typeof text === 'string' ? text : '';
    return { lines: await workOut(getDb(), userId, typed, getMealServices(), undefined, 'eaten') };
  } catch (err) {
    if (err instanceof MealAiUnavailableError) return { error: AI_UNAVAILABLE };
    if (err instanceof ValidationError) return { error: err.fields.text ?? Object.values(err.fields)[0] ?? TRY_AGAIN, field: 'text' };
    logUnexpected('Working out typed food', err);
    return { error: AI_UNAVAILABLE };
  }
}

export type TypedIngredient = { id: string; name: string; source: NutritionSource; per100g: Per100g };
export type TypedFixResult = { ingredient: TypedIngredient } | { errors: Record<string, string> };

/** Runs one fix on a typed line and returns the ingredient it now points at. */
async function typedFix(fix: (userId: string) => Promise<string>): Promise<TypedFixResult> {
  const { userId } = await requireOwner();
  try {
    const id = await fix(userId);
    const row = (await getIngredients(getDb(), userId, [id])).get(id);
    if (!row) return { errors: { form: TRY_AGAIN } };
    return { ingredient: { id: row.id, name: row.name, source: row.source, per100g: per100gOf(row) } };
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields };
    logUnexpected('Typed line fix', err);
    return { errors: { form: TRY_AGAIN } };
  }
}

export async function matchTypedLineAction(target: LineTarget, choice: MatchChoice): Promise<TypedFixResult> {
  return typedFix((userId) => applyMatch(getDb(), userId, target, choice, getMealServices()));
}

export async function labelTypedLineAction(target: LineTarget, input: LabelInput): Promise<TypedFixResult> {
  return typedFix((userId) => applyLabel(getDb(), userId, target, input));
}

export async function logTypedAction(input: { text: string; lines: TypedLineInput[]; day?: string }): Promise<EntryState> {
  const { userId } = await requireOwner();
  let entry: { id: string; day: string; name: string; kcal: number };
  try {
    entry = await logTyped(getDb(), userId, input, new Date());
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields, values: null, saved: 0 };
    logUnexpected('Logging typed food', err);
    return { errors: { form: TRY_AGAIN }, values: null, saved: 0 };
  }
  revalidateScreens();
  return { ...initialEntryState, saved: 1, logged: { id: entry.id, day: entry.day, name: entry.name, kcal: entry.kcal } };
}

export type PhotoActionResult = PhotoResult | { error: string };

/** Works a meal or label photo out. Fields: photo (a file), note (text). The photo is never stored or logged. */
export async function workOutPhotoAction(form: FormData): Promise<PhotoActionResult> {
  const { userId } = await requireOwner();
  try {
    const photo = await photoFromForm(form);
    const note = form.get('note');
    // A type outside the three allowed gets the same message workOutPhoto gives it.
    if (!photo) return { error: PHOTO_BAD_UPLOAD };
    return await workOutPhoto(getDb(), userId, photo, typeof note === 'string' ? note : '', getMealServices());
  } catch (err) {
    if (err instanceof MealAiUnavailableError) return { error: PHOTO_AI_UNAVAILABLE };
    if (err instanceof NothingInPhotoError) return { error: PHOTO_NOTHING_SEEN };
    if (err instanceof ValidationError) return { error: Object.values(err.fields)[0] ?? PHOTO_BAD_UPLOAD };
    logUnexpected('Working out a photo', err);
    return { error: PHOTO_AI_UNAVAILABLE };
  }
}

export async function logLabelAction(input: { name: string; label: LabelInput; grams: number; day?: string; serving?: ServingInput }): Promise<EntryState> {
  const { userId } = await requireOwner();
  let entry: { id: string; day: string; name: string; kcal: number };
  try {
    entry = await logLabel(getDb(), userId, input, new Date());
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields, values: null, saved: 0 };
    logUnexpected('Logging a label', err);
    return { errors: { form: TRY_AGAIN }, values: null, saved: 0 };
  }
  revalidateScreens();
  return { ...initialEntryState, saved: 1, logged: { id: entry.id, day: entry.day, name: entry.name, kcal: entry.kcal } };
}

/** Takes back an entry the panel just logged. An entry already gone (a double tap) still reads as done. */
export async function undoLogAction(id: string): Promise<{ ok: true } | { error: string }> {
  const { userId } = await requireOwner();
  try {
    await deleteFoodEntry(getDb(), userId, id);
  } catch (err) {
    if (!(err instanceof NotFoundError)) {
      logUnexpected('Undoing a food log', err);
      return { error: UNDO_FAILED };
    }
  }
  revalidateScreens();
  return { ok: true };
}
