import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { GymScreen } from '@/components/gym/gym-screen';
import { logDayFor, type Day } from '@/domain/dates';
import { loadGymBook } from '@/server/gym-book';
import { dayString } from '@/server/schemas';

export default async function GymPage({ searchParams }: { searchParams: Promise<{ day?: string | string[] }> }) {
  const { userId } = await requireOwner();
  const now = new Date();
  const today = logDayFor(now);
  const asked = (await searchParams).day;
  let pastDay: Day | null = null;
  if (asked !== undefined) {
    // Only a real day gone by. Today belongs at the plain address, the one saved for offline use.
    if (typeof asked !== 'string' || !dayString.safeParse(asked).success || asked >= today) redirect('/gym');
    pastDay = asked;
  }
  const book = await loadGymBook(getDb(), userId, pastDay ?? today);
  // Stamped before the read, so the stamp never claims more than the book holds.
  return <GymScreen key={pastDay ?? 'today'} book={book} loadedAt={now.getTime()} pastDay={pastDay} />;
}
