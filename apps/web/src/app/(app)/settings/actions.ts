'use server';

import { revalidatePath } from 'next/cache';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { typedNumber } from '@/domain/typed-number';
import { saveProfile, ValidationError, type ProfileInput } from '@/server/profile';
import { refreshPrices } from '@/server/shop/refresh';
import { getShopServices } from '@/server/shop/services';
import type { RefreshState, SettingsFormValues, SettingsState } from './settings-state';

const FIELD_NAMES = [
  'sex',
  'birthDate',
  'heightCm',
  'startWeightKg',
  'goalKgPerWeek',
  'proteinG',
  'fatG',
  'carbsG',
  'ownerFloorKcal',
  'energyUnit',
] as const;

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** A required number, comma or point for the decimal: blank becomes NaN so validation reports it under the field. */
function required(raw: string): number {
  return typedNumber(raw);
}

/** An optional number: blank means "use the default". */
function optional(raw: string): number | null {
  return raw === '' ? null : typedNumber(raw);
}

export async function saveSettings(
  _previous: SettingsState,
  form: FormData,
): Promise<SettingsState> {
  const { userId } = await requireOwner();
  const values: SettingsFormValues = {};
  for (const name of FIELD_NAMES) values[name] = text(form, name);

  const input = {
    sex: values.sex,
    birthDate: values.birthDate,
    heightCm: required(values.heightCm),
    startWeightKg: required(values.startWeightKg),
    goalKgPerWeek: required(values.goalKgPerWeek),
    ownerFloorKcal: optional(values.ownerFloorKcal),
    proteinG: optional(values.proteinG),
    fatG: optional(values.fatG),
    carbsG: optional(values.carbsG),
    energyUnit: values.energyUnit,
  } as ProfileInput;

  try {
    const { goalWarning } = await saveProfile(getDb(), userId, input, new Date());
    revalidatePath('/settings');
    revalidatePath('/today');
    revalidatePath('/progress');
    return { errors: {}, saved: true, goalWarning, values };
  } catch (err) {
    if (err instanceof ValidationError) {
      return { errors: err.fields, saved: false, goalWarning: false, values };
    }
    throw err;
  }
}

/** Refresh now: one manual price run on the shared shop client, held to 50 seconds of requests. */
export async function refreshPricesAction(): Promise<RefreshState> {
  await requireOwner();
  const { client } = getShopServices();
  const { outcome, priced, notFound } = await refreshPrices(getDb(), client, {
    now: () => new Date(),
    budgetMs: 50_000,
    kind: 'manual',
  });
  revalidatePath('/settings');
  return { outcome, priced, notFound };
}
