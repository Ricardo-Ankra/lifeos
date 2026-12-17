'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { logUnexpected, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { logDish, type LogDishInput } from '@/server/eat-out/log-dish';
import { acceptMenu, lookupMenu, refreshMenu, type LookupResult } from '@/server/eat-out/menus';
import { RestaurantAiBusyError, RestaurantAiUnavailableError, type RestaurantAi } from '@/server/eat-out/restaurant-ai';
import { getRestaurantAi } from '@/server/eat-out/services';
import { revalidateScreens } from '../form-fields';

export type LookupAnswer = LookupResult | { status: 'error'; error: string };

const BUSY = 'The free AI is at its limit. Try again in a minute.';
const DOWN = "Couldn't look that up right now. Try again in a moment.";
/** One limit for every AI request an action makes. */
const LOOKUP_MS = 45_000;

/** What the owner is told when an action fails. Only an unexpected failure is logged, and never with owner text. */
function actionError(what: string, err: unknown): string {
  if (err instanceof RestaurantAiBusyError) return BUSY;
  if (err instanceof RestaurantAiUnavailableError) return DOWN;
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
  return lookup('Finding a menu', (userId, ai, signal, now) => lookupMenu(getDb(), userId, ai, name, signal, now));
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
    refreshMenu(getDb(), userId, ai, restaurantId, signal, now),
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
