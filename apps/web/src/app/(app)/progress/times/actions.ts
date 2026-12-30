'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { Day } from '@/domain/dates';
import type { TimedResult } from '@/domain/timed';
import { logUnexpected, NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { addEarlierTime, deleteEarlierTime } from '@/server/timed';
import { revalidateScreens } from '../../form-fields';

export type EarlierResult = { errors?: Record<string, string> };

export async function addEarlierTimeAction(input: TimedResult & { day: Day }): Promise<EarlierResult> {
  const { userId } = await requireOwner();
  try {
    await addEarlierTime(getDb(), userId, input, new Date());
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields };
    logUnexpected('Adding an earlier time', err);
    return { errors: { form: SOMETHING_WRONG } };
  }
  revalidateScreens();
  return {};
}

export async function deleteEarlierTimeAction(id: string): Promise<EarlierResult> {
  const { userId } = await requireOwner();
  try {
    await deleteEarlierTime(getDb(), userId, id);
  } catch (err) {
    // Deleted elsewhere already is what was asked for.
    if (!(err instanceof NotFoundError)) {
      logUnexpected('Deleting an earlier time', err);
      return { errors: { form: SOMETHING_WRONG } };
    }
  }
  revalidateScreens();
  return {};
}
