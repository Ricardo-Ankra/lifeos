'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { EntryState } from '@/components/entry-state';
import type { Slot } from '@/domain/forecast';
import { logUnexpected, NotFoundError, ValidationError } from '@/server/errors';
import { addPlanItems, checkPlanWeek, copyLastWeek, removePlanItem, setPlanItemEaters } from '@/server/plan';
import { confirmPlanItem, logPlanItemPortion, skipPlanItem, undoConfirm, unskipPlanItem } from '@/server/plan-log';
import { failed, readValues, required, revalidateScreens, succeeded } from '../form-fields';

const SOMETHING_WRONG = 'Something went wrong. Try again.';

export type PlanResult = { error?: string };

/** Every value sent under `name`, as the repeated checkboxes send them. */
function readAll(form: FormData, name: string): string[] {
  return form.getAll(name).filter((v): v is string => typeof v === 'string');
}

/** A refusal for a form: the server's own message, or a plain one after logging the surprise. */
function refused(previous: EntryState, err: unknown, values: Record<string, string>, what: string): EntryState {
  if (err instanceof ValidationError || err instanceof NotFoundError) return failed(previous, err, values);
  logUnexpected(what, err);
  return { errors: { form: SOMETHING_WRONG }, values, saved: previous.saved };
}

/** Runs one change to a planned meal and says what went wrong, if anything. */
async function planChange(what: string, change: (userId: string) => Promise<unknown>): Promise<PlanResult> {
  const { userId } = await requireOwner();
  try {
    await change(userId);
  } catch (err) {
    if (err instanceof ValidationError) return { error: Object.values(err.fields)[0] ?? SOMETHING_WRONG };
    if (err instanceof NotFoundError) {
      revalidateScreens();
      return { error: err.message };
    }
    logUnexpected(what, err);
    return { error: SOMETHING_WRONG };
  }
  revalidateScreens();
  return {};
}

export async function addPlanItemsAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['recipeId', 'slot', 'weekStart']);
  const days = readAll(form, 'days');
  const eaterIds = readAll(form, 'eaterIds');
  // Kept as text so the form can tick the same boxes again after a refusal.
  const kept = { ...values, days: days.join(','), eaterIds: eaterIds.join(',') };
  // A filter that matches nothing leaves no meal to send.
  if (values.recipeId === '') return { errors: { form: 'Choose a meal.' }, values: kept, saved: previous.saved };
  try {
    const now = new Date();
    checkPlanWeek(values.weekStart, now);
    await addPlanItems(getDb(), userId, { recipeId: values.recipeId, slot: values.slot as Slot, days, eaterIds }, now);
  } catch (err) {
    return refused(previous, err, kept, 'Planning a meal');
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function setPlanItemEatersAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['id']);
  const eaterIds = readAll(form, 'eaterIds');
  const kept = { ...values, eaterIds: eaterIds.join(',') };
  try {
    await setPlanItemEaters(getDb(), userId, values.id, eaterIds, new Date());
  } catch (err) {
    return refused(previous, err, kept, 'Changing who eats a planned meal');
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function removePlanItemAction(form: FormData): Promise<PlanResult> {
  const { id } = readValues(form, ['id']);
  return planChange('Removing a planned meal', (userId) => removePlanItem(getDb(), userId, id));
}

export async function copyLastWeekAction(form: FormData): Promise<PlanResult> {
  const { weekStart } = readValues(form, ['weekStart']);
  return planChange('Copying last week', (userId) => copyLastWeek(getDb(), userId, weekStart, new Date()));
}

export async function confirmPlanItemAction(id: string): Promise<PlanResult> {
  return planChange('Confirming a planned meal', (userId) => confirmPlanItem(getDb(), userId, id, new Date()));
}

export async function logPlanItemPortionAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['id', 'portions']);
  try {
    await logPlanItemPortion(getDb(), userId, values.id, required(values.portions), new Date());
  } catch (err) {
    return refused(previous, err, values, 'Logging a planned meal');
  }
  revalidateScreens();
  return succeeded(previous);
}

export async function skipPlanItemAction(id: string): Promise<PlanResult> {
  return planChange('Skipping a planned meal', (userId) => skipPlanItem(getDb(), userId, id, new Date()));
}

export async function unskipPlanItemAction(id: string): Promise<PlanResult> {
  return planChange('Undoing a skip', (userId) => unskipPlanItem(getDb(), userId, id));
}

export async function undoConfirmAction(id: string): Promise<PlanResult> {
  return planChange('Undoing a confirm', (userId) => undoConfirm(getDb(), userId, id));
}
