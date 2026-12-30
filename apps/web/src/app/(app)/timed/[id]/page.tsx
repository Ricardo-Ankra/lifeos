import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { GymHeader } from '@/components/gym/gym-header';
import { TimedScreen } from '@/components/timed/timed-screen';
import { noteText, pagePad } from '@/components/ui';
import { logDayFor } from '@/domain/dates';
import { NotFoundError } from '@/server/errors';
import { getProfile } from '@/server/profile';
import { getTimed, lastStations, listTimes, type TimedWorkout } from '@/server/timed';

export default async function TimedPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await requireOwner();
  const { id } = await params;
  const db = getDb();
  const today = logDayFor(new Date());
  let workout: TimedWorkout;
  try {
    workout = await getTimed(db, userId, id);
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
    // Not notFound(): that would also replace the page while a workout just deleted is still on it.
    return (
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <GymHeader title="Workout" />
        <p className={noteText}>That workout no longer exists.</p>
      </main>
    );
  }
  const [times, { energyUnit }] = await Promise.all([listTimes(db, userId, today), getProfile(db, userId)]);
  return <TimedScreen key={id} workout={workout} today={today} last={lastStations(times)} unit={energyUnit} />;
}
