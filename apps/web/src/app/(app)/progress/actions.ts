'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { CarryState, EntryState } from '@/components/entry-state';
import { formatEnergy } from '@/domain/energy';
import { setWeeklyNumber } from '@/server/consistency';
import { logUnexpected, NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { getProfile } from '@/server/profile';
import { deleteWeighIn, upsertWeighIn } from '@/server/weigh-ins';
import { carryShortfall, setCarryOn } from '@/server/week';
import { failed, optional, readValues, required, revalidateScreens, succeeded } from '../form-fields';

export async function saveWeighIn(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['day', 'weightKg', 'bodyFatPct', 'muscleKg']);
  try {
    await upsertWeighIn(getDb(), userId, values.day, required(values.weightKg), new Date(), {
      bodyFatPct: optional(values.bodyFatPct),
      muscleKg: optional(values.muscleKg),
    });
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
      dropped > 0 ? ` ${formatEnergy(dropped, energyUnit, 10)} could not be carried and was dropped.` : '';
    return { message: `Carried ${formatEnergy(carried, energyUnit, 10)} into next week.${droppedNote}`, error: null };
  } catch (err) {
    if (err instanceof ValidationError) return { message: null, error: Object.values(err.fields)[0] };
    throw err;
  }
}

/** Undoes a carry (`on` = "false") or puts it back (`on` = "true"). Fields: weekStart, the week it went into. */
export async function setCarry(_previous: CarryState, form: FormData): Promise<CarryState> {
  const { userId } = await requireOwner();
  const { weekStart, on } = readValues(form, ['weekStart', 'on']);
  const db = getDb();
  try {
    const kcal = await setCarryOn(db, userId, weekStart, on === 'true', new Date());
    const { energyUnit } = await getProfile(db, userId);
    revalidateScreens();
    const amount = formatEnergy(kcal, energyUnit, 10);
    return { message: on === 'true' ? `Put back the ${amount}.` : `Undone. The ${amount} no longer counts.`, error: null };
  } catch (err) {
    if (err instanceof ValidationError) return { message: null, error: Object.values(err.fields)[0] };
    throw err;
  }
}

export async function saveWeeklyNumber(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['perWeek']);
  try {
    await setWeeklyNumber(getDb(), userId, required(values.perWeek), new Date());
  } catch (err) {
    if (err instanceof ValidationError) return failed(previous, err, values);
    logUnexpected('Saving a weekly number', err);
    return { errors: { form: SOMETHING_WRONG }, values, saved: previous.saved };
  }
  revalidateScreens();
  return succeeded(previous);
}

/** Removes the weekly number from this week on. */
export async function removeWeeklyNumber(): Promise<{ error?: string }> {
  const { userId } = await requireOwner();
  try {
    await setWeeklyNumber(getDb(), userId, null, new Date());
  } catch (err) {
    logUnexpected('Removing a weekly number', err);
    return { error: SOMETHING_WRONG };
  }
  revalidateScreens();
  return {};
}
