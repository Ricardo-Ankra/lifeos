import { redirect } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { NewTimed } from '@/components/timed/new-timed';
import { ACTIVITIES } from '@/domain/activities';
import { logDayFor } from '@/domain/dates';
import { TIMED_KINDS } from '@/domain/timed';
import { dayString } from '@/server/schemas';
import { lastStations, listTimes } from '@/server/timed';

type Search = Partial<Record<'day' | 'kind' | 'plan' | 'name', string | string[]>>;

export default async function NewTimedPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireOwner();
  const { day, kind, plan, name } = await searchParams;
  const today = logDayFor(new Date());
  if (day !== undefined && (typeof day !== 'string' || !dayString.safeParse(day).success || day >= today)) redirect('/timed');
  const times = await listTimes(getDb(), userId, today);
  const lastSim = times.filter((t) => t.division !== null).sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  // A plan named after its activity leaves the name to the distance.
  const planName = typeof name === 'string' && !ACTIVITIES.some((a) => a.label === name) ? name : '';
  return (
    <NewTimed
      today={today}
      pastDay={day ?? null}
      kind={TIMED_KINDS.find((k) => k === kind) ?? 'run'}
      plan={typeof plan === 'string' ? { id: plan, name: planName } : null}
      last={lastStations(times)}
      division={lastSim?.division ?? null}
    />
  );
}
