'use server';

import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { EntryState } from '@/components/entry-state';
import { readSet } from '@/components/gym/draft';
import { STARTER_EXERCISES } from '@/domain/starter-exercises';
import type { ExerciseKind } from '@/domain/strength';
import { logUnexpected, NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { addEarlierBest, deleteEarlierBest, openExercise, updateExercise } from '@/server/exercises';
import { failed, readValues, revalidateScreens, succeeded } from '../../form-fields';

export type FormError = { error: string | null };

/** Field errors and a vanished entry go back to the form; anything else is logged and named plainly. */
function refused(previous: EntryState, err: unknown, values: Record<string, string>, what: string): EntryState {
  if (err instanceof ValidationError || err instanceof NotFoundError) return failed(previous, err, values);
  logUnexpected(what, err);
  return { errors: { form: SOMETHING_WRONG }, values, saved: previous.saved };
}

/** Opens a starter (`starter`) or a new name (`name`, `kind`), making the exercise if need be. */
export async function openExerciseAction(_previous: FormError, form: FormData): Promise<FormError> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['starter', 'name', 'kind']);
  const starter = STARTER_EXERCISES.find(({ name }) => name === values.starter);
  let id: string;
  try {
    id = await openExercise(getDb(), userId, starter ?? { name: values.name, kind: values.kind as ExerciseKind });
  } catch (err) {
    if (err instanceof ValidationError) return { error: Object.values(err.fields)[0] };
    logUnexpected('Opening an exercise', err);
    return { error: SOMETHING_WRONG };
  }
  revalidateScreens();
  redirect(`/progress/exercises/${id}`);
}

export async function addEarlierBestAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['id', 'kind', 'weightKg', 'reps', 'day']);
  // The figures are read as a set's are, so both take and refuse the same typing.
  const read = readSet(values.kind as ExerciseKind, { weight: values.weightKg, reps: values.reps, doneAt: null });
  if ('errors' in read) {
    const { weight, reps } = read.errors;
    const errors: Record<string, string> = { ...(weight && { weightKg: weight }), ...(reps && { reps }) };
    return { errors, values, saved: previous.saved };
  }
  try {
    await addEarlierBest(getDb(), userId, values.id, { ...read.figures, day: values.day }, new Date());
  } catch (err) {
    return refused(previous, err, values, 'Adding an earlier best');
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function deleteEarlierBestAction(_previous: FormError, form: FormData): Promise<FormError> {
  const { userId } = await requireOwner();
  const { id } = readValues(form, ['id']);
  try {
    await deleteEarlierBest(getDb(), userId, id);
  } catch (err) {
    // Deleted elsewhere already is what was asked for.
    if (!(err instanceof NotFoundError)) {
      logUnexpected('Deleting an earlier best', err);
      return { error: SOMETHING_WRONG };
    }
  }
  revalidateScreens();
  return { error: null };
}

export async function renameExerciseAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['id', 'name', 'kind']);
  try {
    await updateExercise(getDb(), userId, values.id, { name: values.name, kind: values.kind as ExerciseKind });
  } catch (err) {
    return refused(previous, err, values, 'Renaming an exercise');
  }
  revalidateScreens();
  return succeeded(previous);
}
