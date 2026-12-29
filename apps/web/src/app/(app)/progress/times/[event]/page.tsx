import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { DeleteEarlierTime, EarlierTimeForm } from '@/components/timed/earlier-times';
import { TrendLine } from '@/components/trend-line';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { logDayFor } from '@/domain/dates';
import { bestDayText } from '@/domain/strength-text';
import { bestsByKey, eventName, longestRun, TIMED_EVENTS, trendOf, variationsOf, type DatedResult } from '@/domain/timed';
import { distanceText, paceText, timeText } from '@/domain/timed-text';
import { listTimes } from '@/server/timed';

const HISTORY = 50;

export default async function EventTimesPage({ params }: { params: Promise<{ event: string }> }) {
  const { userId } = await requireOwner();
  const asked = (await params).event;
  const event = TIMED_EVENTS.find((e) => e === asked);
  if (!event) notFound();
  const today = logDayFor(new Date());
  const times = (await listTimes(getDb(), userId, today)).filter((t) => t.event === event);

  const isRun = event === 'run';
  const over = (t: DatedResult) => (isRun ? distanceText(t.metres!) : variationsOf(t)[0].label);
  const bests = [...bestsByKey(times).values()].sort((a, b) =>
    isRun ? a.best.metres! - b.best.metres! : b.latest.localeCompare(a.latest),
  );
  const longest = longestRun(times);
  const trend = trendOf(times);
  const newestFirst = [...times].sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at));
  const logged = newestFirst.filter((t) => t.workoutId !== null);
  const earlier = newestFirst.filter((t) => t.workoutId === null);
  const name = eventName(event);

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/progress/times" aria-label="Back to Runs and Hyrox" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <h1 className={pageTitle}>{name}</h1>
        </header>

        <section aria-labelledby="bests-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="bests-title" className={`${sectionTitle} pb-1`}>
            Bests
          </h2>
          {bests.length === 0 && !longest ? (
            <p className={`${noteText} pt-1 pb-3`}>No best yet. Log one, or add an earlier time below.</p>
          ) : (
            <ul>
              {bests.map(({ key, label, best }) => (
                <li key={key} className="flex min-h-16 items-center gap-3 border-t border-line py-2 first:border-t-0">
                  <p className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-bold">{label}</span>
                    <span className={`block ${noteText}`}>
                      {isRun ? `${paceText(best.metres!, best.seconds)} · ` : ''}
                      {bestDayText(best.day, today)}
                    </span>
                  </p>
                  <p className="shrink-0 text-[0.9375rem] font-bold">{timeText(best.seconds)}</p>
                </li>
              ))}
              {longest && (
                <li className="flex min-h-16 items-center gap-3 border-t border-line py-2 first:border-t-0">
                  <p className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-bold">Longest run</span>
                    <span className={`block ${noteText}`}>{bestDayText(longest.day, today)}</span>
                  </p>
                  <p className="shrink-0 text-[0.9375rem] font-bold">{distanceText(longest.metres!)}</p>
                </li>
              )}
            </ul>
          )}
        </section>

        <section aria-labelledby="time-trend-title" className={`${panel} flex flex-col gap-4 p-5`}>
          <h2 id="time-trend-title" className={sectionTitle}>
            {trend ? `${trend.label}, by day` : 'By day'}
          </h2>
          <TrendLine
            points={trend?.points ?? []}
            unit=""
            decimals={0}
            format={timeText}
            title={`${name}, ${trend?.label ?? ''}`}
            empty="Log the same distance and weight on two different days to see the trend."
          />
          {trend && trend.points.length > 1 && <p className={noteText}>Lower is faster.</p>}
        </section>

        <section aria-labelledby="history-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="history-title" className={`${sectionTitle} pb-1`}>
            Logged
          </h2>
          {logged.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>Nothing logged yet.</p>
          ) : (
            <ul>
              {logged.slice(0, HISTORY).map((t) => (
                <li key={t.id} className="border-t border-line first:border-t-0">
                  <Link
                    href={`/timed/${t.workoutId}`}
                    className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 hover:bg-ground"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.9375rem] leading-5 font-bold">{over(t)}</span>
                      <span className="block text-xs font-semibold text-muted">{bestDayText(t.day, today)}</span>
                    </span>
                    <span className="shrink-0 text-[0.9375rem] font-bold">{timeText(t.seconds)}</span>
                    <ChevronIcon size={16} className="shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="earlier-title" className={`${panel} flex flex-col gap-4 px-5 pt-4 pb-5`}>
          <h2 id="earlier-title" className={sectionTitle}>
            Earlier times
          </h2>
          {earlier.length > 0 && (
            <ul aria-label="Earlier times">
              {earlier.map((t) => (
                <li key={t.id} className="flex min-h-14 items-center gap-3 border-t border-line first:border-t-0">
                  <p className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-bold">{timeText(t.seconds)}</span>
                    <span className="block text-xs font-semibold text-muted">
                      {over(t)} · {bestDayText(t.day, today)}
                    </span>
                  </p>
                  <DeleteEarlierTime id={t.id} label={`Delete earlier time ${timeText(t.seconds)}, ${over(t)}`} />
                </li>
              ))}
            </ul>
          )}
          <EarlierTimeForm event={event} today={today} />
        </section>
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="progress" />
    </>
  );
}
