'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { EntryState } from '@/components/entry-state';
import { NotFoundError } from '@/server/errors';
import { addFoodEntry, deleteFoodEntry, updateFoodEntry } from '@/server/food-log';
import { getProfile } from '@/server/profile';
import { addWorkout, deleteWorkout, updateWorkout } from '@/server/workouts';
import { failed, optional, readValues, required, revalidateScreens, succeeded } from '../form-fields';

const FOOD_FIELDS = ['name', 'value', 'proteinG', 'carbsG', 'fatG', 'day'] as const;
const WORKOUT_FIELDS = ['name', 'kcal', 'minutes', 'day'] as const;

async function foodInput(userId: string, values: Record<string, string>) {
  const { energyUnit } = await getProfile(getDb(), userId);
  return {
    name: values.name,
    value: required(values.value),
    unit: energyUnit,
    proteinG: optional(values.proteinG),
    carbsG: optional(values.carbsG),
    fatG: optional(values.fatG),
  };
}

function workoutInput(values: Record<string, string>) {
  return { name: values.name, kcal: required(values.kcal), minutes: required(values.minutes) };
}

export async function addFood(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, FOOD_FIELDS);
  try {
    const input = await foodInput(userId, values);
    await addFoodEntry(getDb(), userId, { ...input, day: values.day || undefined }, new Date());
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function updateFood(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, [...FOOD_FIELDS, 'id']);
  try {
    const input = await foodInput(userId, values);
    await updateFoodEntry(getDb(), userId, values.id, { ...input, day: values.day }, new Date());
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous);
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
