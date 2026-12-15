'use server';

import { revalidatePath } from 'next/cache';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { EntryState } from '@/components/entry-state';
import { addEater, deleteEater, updateEater } from '@/server/eaters';
import { logUnexpected, NotFoundError } from '@/server/errors';
import { failed, readValues, required, revalidateScreens, succeeded } from '../form-fields';

export async function addEaterAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['name', 'factor']);
  try {
    await addEater(getDb(), userId, { name: values.name, factor: required(values.factor) });
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  revalidatePath('/settings');
  return succeeded(previous);
}

export async function updateEaterAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['id', 'name', 'factor']);
  try {
    await updateEater(getDb(), userId, values.id, { name: values.name, factor: required(values.factor) });
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  revalidatePath('/settings');
  return succeeded(previous);
}

export async function deleteEaterAction(form: FormData): Promise<void> {
  const { userId } = await requireOwner();
  const { id } = readValues(form, ['id']);
  try {
    await deleteEater(getDb(), userId, id);
  } catch (err) {
    // Already gone (for example a double tap): nothing left to delete.
    if (!(err instanceof NotFoundError)) {
      logUnexpected('Deleting a household member', err);
      throw err;
    }
  }
  revalidateScreens();
  revalidatePath('/settings');
}
