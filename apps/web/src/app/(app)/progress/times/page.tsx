import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { TimeRows } from '@/components/timed/time-rows';
import { pagePad, pageTitle, panel, primaryButton, sectionTitle } from '@/components/ui';
import { logDayFor } from '@/domain/dates';
import { eventName, STATIONS, timesRows, type TimedEvent } from '@/domain/timed';
import { listTimes } from '@/server/timed';

const GROUPS: { title: string; events: readonly TimedEvent[] }[] = [
  { title: 'Runs', events: ['run'] },
  { title: 'Full sim', events: ['sim'] },
  { title: 'Stations', events: STATIONS },
];

export default async function TimesPage() {
  const { userId } = await requireOwner();
  const today = logDayFor(new Date());
  const rows = timesRows(await listTimes(getDb(), userId, today));

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/progress" aria-label="Back to Progress" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <h1 className={pageTitle}>Runs and Hyrox</h1>
        </header>
        {GROUPS.map(({ title, events }) => {
          const done = rows.filter((r) => events.includes(r.event));
          const open = events.filter((e) => !done.some((r) => r.event === e));
          return (
            <section key={title} aria-label={title} className={`${panel} px-5 pt-4 pb-2`}>
              <h2 className={`${sectionTitle} pb-1`}>{title}</h2>
              {done.length > 0 && <TimeRows label={`${title}, best times`} rows={done} today={today} />}
              {open.length > 0 && (
                <ul aria-label={`${title}, no best yet`} className={done.length > 0 ? 'border-t border-line' : ''}>
                  {open.map((event) => (
                    <li key={event} className="border-t border-line first:border-t-0">
                      <Link
                        href={`/progress/times/${event}`}
                        className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 hover:bg-ground"
                      >
                        <span className="min-w-0 flex-1 text-[0.9375rem] font-bold">{eventName(event)}</span>
                        <span className="shrink-0 text-sm font-semibold text-muted">No best yet</span>
                        <ChevronIcon size={16} className="shrink-0 text-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        <Link href="/timed" className={`${primaryButton} w-full`}>
          Log a run or Hyrox
        </Link>
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="progress" />
    </>
  );
}
