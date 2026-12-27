'use server';

import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { logDayFor } from '@/domain/dates';
import type { FinishedSession, GymBook } from '@/domain/gym-book';
import { logUnexpected, NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { loadGymBook } from '@/server/gym-book';
import { deleteGymSession, saveGymSession, updateGymSession, type SavedSession } from '@/server/gym-sessions';
import { revalidateScreens } from '../form-fields';

/** `loadedAt` is the server's clock, so the phone can tell which of two books is the later. */
type LoadedBook = { book: GymBook; loadedAt: number };
export type SendResult = ({ saved: SavedSession } & LoadedBook) | { refused: string } | { error: string };

async function bookNow(userId: string): Promise<LoadedBook> {
  // Stamped before reading, so the stamp never claims more than the book holds.
  const now = new Date();
  return { book: await loadGymBook(getDb(), userId, logDayFor(now)), loadedAt: now.getTime() };
}

function failure(what: string, err: unknown): { refused: string } | { error: string } {
  if (err instanceof ValidationError) return { refused: Object.values(err.fields)[0] };
  if (err instanceof NotFoundError) return { refused: 'That session no longer exists.' };
  logUnexpected(what, err);
  return { error: SOMETHING_WRONG };
}

/** Safe to repeat: a session already saved is answered as saved. */
export async function sendGymSessionAction(session: FinishedSession): Promise<SendResult> {
  const { userId } = await requireOwner();
  try {
    const saved = await saveGymSession(getDb(), userId, session, new Date());
    revalidateScreens();
    return { saved, ...(await bookNow(userId)) };
  } catch (err) {
    return failure('Saving a gym session', err);
  }
}

export async function updateGymSessionAction(session: FinishedSession): Promise<SendResult> {
  const { userId } = await requireOwner();
  try {
    const saved = await updateGymSession(getDb(), userId, session, new Date());
    revalidateScreens();
    return { saved, ...(await bookNow(userId)) };
  } catch (err) {
    return failure('Changing a gym session', err);
  }
}

export async function deleteGymSessionAction(id: string): Promise<LoadedBook | { error: string }> {
  const { userId } = await requireOwner();
  try {
    await deleteGymSession(getDb(), userId, id).catch((err: unknown) => {
      // Already gone (a double tap, or a first try whose answer was lost): nothing left to delete.
      if (!(err instanceof NotFoundError)) throw err;
    });
    revalidateScreens();
    return await bookNow(userId);
  } catch (err) {
    logUnexpected('Deleting a gym session', err);
    return { error: SOMETHING_WRONG };
  }
}
