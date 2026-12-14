'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { CarryState, EntryState } from '@/components/entry-state';
import { formatEnergy } from '@/domain/energy';
import { NotFoundError, ValidationError } from '@/server/errors';
import { getProfile } from '@/server/profile';
import { deleteWeighIn, upsertWeighIn } from '@/server/weigh-ins';
import { carryShortfall } from '@/server/week';
import { failed, readValues, required, revalidateScreens, succeeded } from '../form-fields';

export async function saveWeighIn(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['day', 'weightKg']);
  try {
    await upsertWeighIn(getDb(), userId, values.day, required(values.weightKg), new Date());
  } catch (err) {
    return failed(previous, err, values);
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function removeWeighIn(form: FormData): Promise<void> {
  const { userId } = await requireOwner();
  const { id } = readValues(form, ['id']);
  try {
    await deleteWeighIn(getDb(), userId, id);
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
  }
  revalidateScreens();
}

export async function carryIntoNextWeek(_previous: CarryState, form: FormData): Promise<CarryState> {
  const { userId } = await requireOwner();
  const { weekStart } = readValues(form, ['weekStart']);
  const now = new Date();
  const db = getDb();
  try {
    const { carried, dropped } = await carryShortfall(db, userId, weekStart, now);
    if (carried === 0 && dropped === 0) {
      revalidateScreens();
      return { message: 'Nothing to carry.', error: null };
    }
    const { energyUnit } = await getProfile(db, userId);
    revalidateScreens();
    const droppedNote =
      dropped > 0 ? ` ${formatEnergy(dropped, energyUnit, 10)} could not be carried again and was dropped.` : '';
    return { message: `Carried ${formatEnergy(carried, energyUnit, 10)} into next week.${droppedNote}`, error: null };
  } catch (err) {
    if (err instanceof ValidationError) return { message: null, error: Object.values(err.fields)[0] };
    throw err;
  }
}
