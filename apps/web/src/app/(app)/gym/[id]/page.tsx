import { notFound } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { EditSession } from '@/components/gym/edit-session';
import { logDayFor } from '@/domain/dates';
import { NotFoundError } from '@/server/errors';
import { loadGymBook } from '@/server/gym-book';
import { getGymSession } from '@/server/gym-sessions';

export default async function GymSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await requireOwner();
  const { id } = await params;
  const db = getDb();
  const session = await getGymSession(db, userId, id).catch((err: unknown) => {
    if (err instanceof NotFoundError) notFound();
    throw err;
  });
  // For the list of exercises, with nothing from after the session's day.
  const book = await loadGymBook(db, userId, session.day);
  return <EditSession session={session} book={book} today={logDayFor(new Date())} />;
}
