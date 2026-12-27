'use server';

import { requireOwner } from '@/auth/session';
import { TRY_AGAIN } from '@/components/attempt';
import { getDb } from '@/db/client';
import type { DayRating } from '@/domain/day-rating';
import { setDayRating } from '@/server/day-ratings';
import { logUnexpected, ValidationError } from '@/server/errors';
import { revalidateScreens } from '../form-fields';

/** Saves how a day gone by really went. */
export async function rateDayAction(input: { day: string; rating: DayRating }): Promise<{ ok: true } | { error: string }> {
  const { userId } = await requireOwner();
  try {
    await setDayRating(getDb(), userId, input, new Date());
  } catch (err) {
    if (err instanceof ValidationError) return { error: Object.values(err.fields)[0] };
    logUnexpected('Rating a day', err);
    return { error: TRY_AGAIN };
  }
  revalidateScreens();
  return { ok: true };
}
