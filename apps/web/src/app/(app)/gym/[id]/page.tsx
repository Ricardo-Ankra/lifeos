import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { EditSession, type SavedToEdit } from '@/components/gym/edit-session';
import { logDayFor } from '@/domain/dates';
import { NotFoundError } from '@/server/errors';
import { loadGymBook } from '@/server/gym-book';
import { getGymSession } from '@/server/gym-sessions';

/** Null when there is no such session. */
async function loadToEdit(userId: string, id: string): Promise<SavedToEdit | null> {
  const db = getDb();
  try {
    const session = await getGymSession(db, userId, id);
    // The book is for the list of exercises, with nothing from after the session's day.
    return { session, book: await loadGymBook(db, userId, session.day) };
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

export default async function GymSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await requireOwner();
  const { id } = await params;
  // Not notFound(): that would also replace the page while a session just deleted is still on it.
  return <EditSession key={id} saved={await loadToEdit(userId, id)} today={logDayFor(new Date())} />;
}
