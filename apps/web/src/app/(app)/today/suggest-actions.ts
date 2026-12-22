'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { UNDO_FAILED, type LoggedEntry } from '@/components/entry-state';
import { logUnexpected, ValidationError } from '@/server/errors';
import { isAiBusy, MealAiUnavailableError } from '@/server/meal-ai';
import { getMealServices } from '@/server/meal-services';
import { suggestFromAi, suggestFromSaved, type SuggestOutcome } from '@/server/suggest';
import { logSuggestion, suggestionInputSchema, undoSuggestion, type SuggestionPick } from '@/server/suggest-log';
import { revalidateScreens } from '../form-fields';

const TRY_AGAIN = "Couldn't do that right now. Try again in a moment.";

const AI_UNAVAILABLE = "Couldn't work that out right now. Try again in a moment.";

const messageOf = (err: unknown, what: string): { error: string } => {
  if (err instanceof ValidationError) return { error: err.fields.form ?? Object.values(err.fields)[0] ?? TRY_AGAIN };
  logUnexpected(what, err);
  return { error: TRY_AGAIN };
};

export async function suggestAction(insteadOf: string | null): Promise<SuggestOutcome | { error: string }> {
  const { userId } = await requireOwner();
  try {
    return await suggestFromSaved(getDb(), userId, new Date(), insteadOf);
  } catch (err) {
    return messageOf(err, 'Suggesting a meal');
  }
}

/** Meal ideas from the AI. The saved-food cards already on screen are the caller's to keep when this fails. */
export async function suggestAiAction(insteadOf: string | null): Promise<SuggestOutcome | { error: string }> {
  const { userId } = await requireOwner();
  try {
    return await suggestFromAi(getDb(), userId, new Date(), insteadOf, getMealServices());
  } catch (err) {
    if (err instanceof MealAiUnavailableError || isAiBusy(err)) return { error: AI_UNAVAILABLE };
    return messageOf(err, 'Asking the AI for a meal');
  }
}

export async function logSuggestionAction(input: {
  pick: SuggestionPick;
  insteadOf: string | null;
}): Promise<{ entry: LoggedEntry; replaced: string | null } | { error: string }> {
  const { userId } = await requireOwner();
  // The body comes from the browser: a malformed one is refused, whatever the types say.
  const parsed = suggestionInputSchema.safeParse(input);
  if (!parsed.success) return { error: TRY_AGAIN };
  let done;
  try {
    done = await logSuggestion(getDb(), userId, parsed.data, new Date());
  } catch (err) {
    return messageOf(err, 'Logging a suggestion');
  }
  revalidateScreens();
  const { replaced, ...entry } = done;
  return { entry, replaced };
}

export async function undoSuggestionAction(input: {
  logId: string;
  replaced: string | null;
}): Promise<{ ok: true } | { error: string }> {
  const { userId } = await requireOwner();
  try {
    await undoSuggestion(getDb(), userId, input);
  } catch (err) {
    logUnexpected('Undoing a suggestion', err);
    return { error: UNDO_FAILED };
  }
  revalidateScreens();
  return { ok: true };
}
