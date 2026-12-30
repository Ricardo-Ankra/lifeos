'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { TimedInput } from '@/domain/timed';
import { logUnexpected, NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { saveTimed, updateTimed } from '@/server/timed';
import { deleteWorkout } from '@/server/workouts';
import { revalidateScreens } from '../form-fields';

export type TimedSaved = { id: string } | { errors: Record<string, string> };

/** Saves a new workout, which is safe to repeat, or with `editing` changes a saved one. */
export async function saveTimedAction(input: TimedInput, editing: boolean): Promise<TimedSaved> {
  const { userId } = await requireOwner();
  let id: string;
  try {
    ({ id } = await (editing ? updateTimed : saveTimed)(getDb(), userId, input, new Date()));
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields };
    if (err instanceof NotFoundError) return { errors: { form: 'That workout no longer exists.' } };
    logUnexpected('Saving a timed workout', err);
    return { errors: { form: SOMETHING_WRONG } };
  }
  revalidateScreens();
  return { id };
}

export async function deleteTimedAction(id: string): Promise<{ error?: string }> {
  const { userId } = await requireOwner();
  try {
    await deleteWorkout(getDb(), userId, id);
  } catch (err) {
    // Already gone is what was asked for.
    if (!(err instanceof NotFoundError)) {
      logUnexpected('Deleting a timed workout', err);
      return { error: SOMETHING_WRONG };
    }
  }
  revalidateScreens();
  return {};
}
