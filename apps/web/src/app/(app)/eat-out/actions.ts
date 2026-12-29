'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import type { CheckRow } from '@/domain/eating-out';
import { kjToKcal, type EnergyUnit } from '@/domain/energy';
import { logUnexpected, NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import {
  checkDishes,
  correctDish,
  DISH_GONE,
  isObject,
  KCAL_MESSAGE,
  setDishHidden,
  type DishRef,
  type RestaurantRef,
} from '@/server/eat-out/dishes';
import { logDish, type LogDishInput } from '@/server/eat-out/log-dish';
import { AI_BUSY, AI_DOWN } from '@/server/eat-out/messages';
import { acceptMenu, lookupMenu, refreshMenu, type LookupResult } from '@/server/eat-out/menus';
import { RestaurantAiBusyError, RestaurantAiUnavailableError, type RestaurantAi } from '@/server/eat-out/restaurant-ai';
import { getOfficialMenuReader, getRestaurantAi } from '@/server/eat-out/services';
import { revalidateScreens } from '../form-fields';

export type LookupAnswer = LookupResult | { status: 'error'; error: string };

/** One limit for every AI request an action makes. */
const LOOKUP_MS = 45_000;

/** What the owner is told when an action fails. Only an unexpected failure is logged, and never with owner text. */
function actionError(what: string, err: unknown): string {
  if (err instanceof RestaurantAiBusyError) return AI_BUSY;
  if (err instanceof RestaurantAiUnavailableError) return AI_DOWN;
  if (err instanceof ValidationError) return Object.values(err.fields)[0] ?? SOMETHING_WRONG;
  logUnexpected(what, err);
  return SOMETHING_WRONG;
}

type Lookup = (userId: string, ai: RestaurantAi, signal: AbortSignal, now: Date) => Promise<LookupResult>;

/** Runs one lookup under a single 45 second limit. A saved menu refreshes the screens. */
async function lookup(what: string, run: Lookup): Promise<LookupAnswer> {
  const { userId } = await requireOwner();
  const now = new Date();
  const signal = AbortSignal.timeout(LOOKUP_MS);
  let result: LookupResult;
  try {
    result = await run(userId, getRestaurantAi(), signal, now);
  } catch (err) {
    return { status: 'error', error: actionError(what, err) };
  }
  if (result.status === 'ready') revalidateScreens();
  return result;
}

/** Opens a saved restaurant by what was typed, or searches for its menu. */
export async function findMenuAction(name: string): Promise<LookupAnswer> {
  return lookup('Finding a menu', (userId, ai, signal, now) =>
    lookupMenu(getDb(), userId, ai, name, signal, now, getOfficialMenuReader()),
  );
}

/** Saves a menu the owner said Yes to. With a restaurant, it replaces that restaurant's menu. */
export async function acceptMenuAction(draft: unknown, restaurantId: string | null): Promise<LookupAnswer> {
  return lookup('Saving a menu', (userId, ai, signal, now) =>
    acceptMenu(getDb(), userId, ai, draft, restaurantId, signal, now),
  );
}

/** Reads a saved restaurant's menu again. */
export async function refreshMenuAction(restaurantId: string): Promise<LookupAnswer> {
  return lookup('Refreshing a menu', (userId, ai, signal, now) =>
    refreshMenu(getDb(), userId, ai, restaurantId, signal, now, getOfficialMenuReader()),
  );
}

/** Logs a restaurant dish for the current log day, in place of any planned meals named. */
export async function logDishAction(input: LogDishInput): Promise<{ error?: string }> {
  const { userId } = await requireOwner();
  try {
    await logDish(getDb(), userId, input, new Date());
  } catch (err) {
    return { error: actionError('Logging a dish', err) };
  }
  revalidateScreens();
  return {};
}

export type CheckAnswer = { rows: CheckRow[]; missed: string[] } | { error: string };

/** Checks up to five typed dishes against the restaurant's saved menu. Saves nothing. */
export async function checkDishesAction(where: RestaurantRef, text: string): Promise<CheckAnswer> {
  const { userId } = await requireOwner();
  const signal = AbortSignal.timeout(LOOKUP_MS);
  let result: { rows: CheckRow[]; missed: string[] };
  try {
    result = await checkDishes(getDb(), userId, getRestaurantAi(), where, text, signal);
  } catch (err) {
    return { error: actionError('Checking dishes', err) };
  }
  // Nothing was saved, but the page is read again so every matched dish is on it as it is now.
  revalidateScreens();
  return result;
}

export type TypedFigure = { value: number; unit: EnergyUnit; proteinG?: number; carbsG?: number; fatG?: number; fibreG?: number };
export type CorrectAnswer = { restaurantId: string; dishId: string } | { error: string };

/** A blank macro or fibre is null, so it is scaled from the old figure. Anything else goes on to be checked. */
const typedMacro = (value: unknown): unknown => (value === undefined ? null : value);

/**
 * The owner's own figure for a dish, typed in their unit. A typed dish, and a restaurant that
 * exists only as typed, are saved first.
 */
export async function correctDishAction(where: RestaurantRef, dish: DishRef, typed: TypedFigure): Promise<CorrectAnswer> {
  const { userId } = await requireOwner();
  let saved: { restaurantId: string; dishId: string };
  try {
    if (!isObject(typed) || (typed.unit !== 'kcal' && typed.unit !== 'kj')) {
      throw new ValidationError({ kcal: KCAL_MESSAGE });
    }
    const value: unknown = typed.value;
    const kcal = typed.unit === 'kj' && typeof value === 'number' ? kjToKcal(value) : value;
    // correctDish checks every figure as unknown input, so what was sent goes on as it came.
    const figures = {
      kcal: kcal as number,
      proteinG: typedMacro(typed.proteinG) as number | null,
      carbsG: typedMacro(typed.carbsG) as number | null,
      fatG: typedMacro(typed.fatG) as number | null,
      fibreG: typedMacro(typed.fibreG) as number | null,
    };
    saved = await correctDish(getDb(), userId, where, dish, figures, new Date());
  } catch (err) {
    return { error: actionError('Correcting a dish', err) };
  }
  revalidateScreens();
  return saved;
}

/** Hides a dish from the picks ("Not for me"), or brings it back. */
export async function setDishHiddenAction(dishId: string, hidden: boolean): Promise<{ error?: string }> {
  const { userId } = await requireOwner();
  try {
    await setDishHidden(getDb(), userId, dishId, hidden);
  } catch (err) {
    // The dish went with a refreshed menu, or never was this owner's.
    if (err instanceof NotFoundError) return { error: DISH_GONE };
    return { error: actionError('Hiding a dish', err) };
  }
  revalidateScreens();
  return {};
}
