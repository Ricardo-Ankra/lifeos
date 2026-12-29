'use server';

import { notFound, redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { EntryState } from '@/components/entry-state';
import { logUnexpected, NotFoundError, ValidationError } from '@/server/errors';
import { checkServing, saveLabelFood, type LabelInput, type ServingInput } from '@/server/ingredients';
import { isAiBusy, MealAiUnavailableError } from '@/server/meal-ai';
import { getMealServices } from '@/server/meal-services';
import { deleteFood, updateFood } from '@/server/my-foods';
import { NotALabelError, readLabel, type LabelDraft } from '@/server/photo';
import { getProfile } from '@/server/profile';
import { photoFromForm } from '../../photo-form';
import { boxed, failed, optional, readValues, required, revalidateScreens } from '../../form-fields';

const BAD_UPLOAD = "Couldn't use that photo. Try taking it again from the camera.";
const NOT_A_LABEL = "Couldn't see a nutrition label in that photo. Try again closer to the label.";
const SCAN_BUSY = 'Too many scans in a minute. Wait a moment and try again.';
const SCAN_AI_DOWN = "Couldn't work that out right now. Try again in a moment.";
const TRY_AGAIN = "Couldn't do that right now. Try again in a moment.";
const EDIT_FIELDS = ['id', 'name', 'value', 'proteinG', 'carbsG', 'fatG', 'fibreG', 'servingG', 'servingName'] as const;

/** Reads a nutrition label photo into a draft. Field: photo (a file). Nothing is saved or stored. */
export async function scanLabelAction(form: FormData): Promise<{ label: LabelDraft } | { error: string }> {
  const { userId } = await requireOwner();
  try {
    const photo = await photoFromForm(form);
    if (!photo) return { error: BAD_UPLOAD };
    return { label: await readLabel(getDb(), userId, photo, getMealServices()) };
  } catch (err) {
    if (err instanceof NotALabelError) return { error: NOT_A_LABEL };
    if (isAiBusy(err)) return { error: SCAN_BUSY };
    if (err instanceof MealAiUnavailableError) return { error: SCAN_AI_DOWN };
    if (err instanceof ValidationError) return { error: Object.values(err.fields)[0] ?? BAD_UPLOAD };
    logUnexpected('Scanning a label', err);
    return { error: SCAN_AI_DOWN };
  }
}

export async function saveScannedFoodAction(input: {
  name: string;
  label: LabelInput;
  serving: ServingInput;
}): Promise<{ id: string } | { errors: Record<string, string> }> {
  const { userId } = await requireOwner();
  let id: string;
  try {
    const serving = checkServing(input.serving);
    id = await saveLabelFood(getDb(), userId, input.name, input.label, serving);
  } catch (err) {
    if (err instanceof ValidationError) return { errors: err.fields };
    logUnexpected('Saving a scanned food', err);
    return { errors: { form: TRY_AGAIN } };
  }
  revalidateScreens();
  return { id };
}

export async function updateFoodAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, EDIT_FIELDS);
  let missing = false;
  try {
    const { energyUnit } = await getProfile(getDb(), userId);
    await updateFood(getDb(), userId, values.id, {
      name: values.name,
      label: {
        value: required(values.value),
        unit: energyUnit,
        proteinG: required(values.proteinG),
        carbsG: required(values.carbsG),
        fatG: required(values.fatG),
        fibreG: boxed(form, 'fibreG'),
      },
      serving: {
        servingG: optional(values.servingG) ?? null,
        servingName: values.servingName === '' ? null : values.servingName,
      },
    });
  } catch (err) {
    if (err instanceof NotFoundError) missing = true;
    else if (err instanceof ValidationError) return failed(previous, err, values);
    else {
      logUnexpected('Saving a food', err);
      return { errors: { form: TRY_AGAIN }, values, saved: previous.saved };
    }
  }
  if (missing) notFound();
  revalidateScreens();
  redirect(`/meals/foods?saved=${encodeURIComponent(values.id)}`);
}

export async function deleteFoodAction(previous: EntryState, form: FormData): Promise<EntryState> {
  const { userId } = await requireOwner();
  const values = readValues(form, ['id']);
  let missing = false;
  try {
    await deleteFood(getDb(), userId, values.id);
  } catch (err) {
    if (err instanceof NotFoundError) missing = true;
    else if (err instanceof ValidationError) return { errors: err.fields, values, saved: previous.saved };
    else {
      logUnexpected('Deleting a food', err);
      return { errors: { form: TRY_AGAIN }, values, saved: previous.saved };
    }
  }
  if (missing) notFound();
  revalidateScreens();
  redirect('/meals/foods');
}
