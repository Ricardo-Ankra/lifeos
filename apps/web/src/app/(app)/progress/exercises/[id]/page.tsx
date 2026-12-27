import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { DeleteEarlierBest, EarlierBestForm, RenameExercise } from '@/components/gym/exercise-forms';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { TrendLine } from '@/components/trend-line';
import { noteText, pagePad, pageTitle, panel, sectionTitle } from '@/components/ui';
import { logDayFor } from '@/domain/dates';
import type { BestKind } from '@/domain/strength';
import { bestDayText, bestText, setsText } from '@/domain/strength-text';
import { NotFoundError } from '@/server/errors';
import { loadExercise, type ExercisePage } from '@/server/gym-book';

// The order they are listed in.
const BEST_ORDER: BestKind[] = ['tested', 'estimated', 'heaviest', 'reps', 'added'];

const TREND_NAMES: Record<BestKind, string> = {
  tested: 'Tested 1 rep max',
  estimated: 'Estimated 1 rep max',
  heaviest: 'Heaviest set',
  reps: 'Most reps in one set',
  added: 'Heaviest added weight',
};

function Trend({ name, trend, trendKind }: Pick<ExercisePage, 'trend' | 'trendKind'> & { name: string }) {
  // An estimate is read to the nearest 0.5 kg, as everywhere else. A lifted weight stays as it was.
  const points = trend.map((p) => (p.estimated ? { ...p, value: Math.round(p.value * 2) / 2 } : p));
  const inReps = trendKind === 'reps';
  const fine = points.some((p) => !Number.isInteger(p.value * 10));
  const what = trendKind ? TREND_NAMES[trendKind] : null;
  return (
    <section aria-labelledby="exercise-trend-title" className={`${panel} flex flex-col gap-4 p-5`}>
      <h2 id="exercise-trend-title" className={sectionTitle}>
        {what ? `${what} by session` : 'By session'}
      </h2>
      <TrendLine
        points={points}
        unit={inReps ? 'reps' : 'kg'}
        decimals={inReps ? 0 : fine ? 2 : 1}
        title={`${name}, ${what?.toLowerCase() ?? 'by session'}`}
        empty="Log this exercise on two different days to see the trend."
      />
    </section>
  );
}

export default async function ExerciseProgressPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await requireOwner();
  const { id } = await params;
  const today = logDayFor(new Date());
  let page: ExercisePage;
  try {
    page = await loadExercise(getDb(), userId, id, today);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const { exercise, kindFixed, bests, trend, trendKind, sessions, earlier } = page;
  const { kind, name } = exercise;
  const listed = BEST_ORDER.flatMap((of) => {
    const best = bests[of];
    return best ? [{ of, ...bestText(of, best), day: bestDayText(best.day, today) }] : [];
  });

  return (
    <>
      <main className={`flex flex-1 flex-col gap-6 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/progress/exercises" aria-label="Back to All exercises" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <h1 className={`${pageTitle} min-w-0 [overflow-wrap:anywhere]`}>{name}</h1>
        </header>

        <section aria-labelledby="bests-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="bests-title" className={`${sectionTitle} pb-1`}>
            Bests
          </h2>
          {listed.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>No bests yet. Log a set or add an earlier best.</p>
          ) : (
            <ul>
              {listed.map((best) => (
                <li key={best.of} className="flex min-h-16 items-center gap-3 border-t border-line py-2 first:border-t-0">
                  <p className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-bold">{best.figure}</span>
                    <span className={`block ${noteText}`}>{best.label}</span>
                  </p>
                  <p className="shrink-0 text-sm font-semibold text-muted">{best.day}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Trend name={name} trend={trend} trendKind={trendKind} />

        <section aria-labelledby="sessions-title" className={`${panel} px-5 pt-4 pb-2`}>
          <h2 id="sessions-title" className={`${sectionTitle} pb-1`}>
            Sessions
          </h2>
          {sessions.length === 0 ? (
            <p className={`${noteText} pt-1 pb-3`}>No sessions with this exercise yet.</p>
          ) : (
            <ul>
              {sessions.map((session) => (
                <li key={session.id} className="border-t border-line first:border-t-0">
                  <Link
                    href={`/gym/${session.id}`}
                    className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 hover:bg-ground"
                  >
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <span className="block text-[0.9375rem] leading-5 font-bold">{setsText(kind, session.sets)}</span>
                      <span className="block text-xs font-semibold text-muted">
                        {bestDayText(session.day, today)} · {session.name}
                      </span>
                    </span>
                    <ChevronIcon size={16} className="shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="earlier-title" className={`${panel} flex flex-col gap-4 px-5 pt-4 pb-5`}>
          <h2 id="earlier-title" className={sectionTitle}>
            Earlier bests
          </h2>
          {earlier.length > 0 && (
            <ul aria-label="Earlier bests">
              {earlier.map((best) => {
                const day = bestDayText(best.day, today);
                const sets = setsText(kind, [best.set]);
                // A bodyweight set with nothing added is a bare count, which needs its word here.
                const figures = /^\d+$/.test(sets) ? `${sets} ${best.set.reps === 1 ? 'rep' : 'reps'}` : sets;
                return (
                  <li key={best.id} className="flex min-h-14 items-center gap-3 border-t border-line first:border-t-0">
                    <p className="min-w-0 flex-1 text-[0.9375rem] font-bold">{figures}</p>
                    <p className="shrink-0 text-sm font-semibold text-muted">{day}</p>
                    <DeleteEarlierBest id={best.id} label={`Delete earlier best ${figures}, ${day}`} />
                  </li>
                );
              })}
            </ul>
          )}
          <EarlierBestForm id={exercise.id} kind={kind} today={today} />
        </section>

        <div className={`${panel} px-5 py-2`}>
          <RenameExercise id={exercise.id} name={name} kind={kind} kindFixed={kindFixed} />
        </div>
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="progress" />
    </>
  );
}
