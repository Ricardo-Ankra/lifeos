import Link from 'next/link';
import { requireOwner } from '@/auth/session';
import { getDb } from '@/db/client';
import { BottomTabs } from '@/components/bottom-tabs';
import { DayWatch } from '@/components/day-watch';
import { NewExercise, StarterList } from '@/components/gym/exercise-forms';
import { BackIcon, ChevronIcon } from '@/components/icons';
import { input, pagePad, pageTitle, panel, secondaryButton } from '@/components/ui';
import { logDayFor } from '@/domain/dates';
import { normaliseName } from '@/domain/nutrition';
import { STARTER_EXERCISES } from '@/domain/starter-exercises';
import { loadGymBook } from '@/server/gym-book';

export default async function AllExercisesPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { userId } = await requireOwner();
  const today = logDayFor(new Date());
  const [{ exercises }, params] = await Promise.all([loadGymBook(getDb(), userId, today), searchParams]);
  const q = (typeof params.q === 'string' ? params.q : '').trim().slice(0, 100);
  const wanted = normaliseName(q);
  const named = ({ name }: { name: string }) => normaliseName(name).includes(wanted);
  const taken = new Set(exercises.map(({ name }) => normaliseName(name)));
  const own = exercises.filter(named);
  const starters = STARTER_EXERCISES.filter(({ name }) => !taken.has(normaliseName(name)));
  const offered = starters.filter(named).map(({ name }) => name);
  const isNew = wanted !== '' && ![...exercises, ...starters].some(({ name }) => normaliseName(name) === wanted);

  return (
    <>
      <main className={`flex flex-1 flex-col gap-5 ${pagePad}`}>
        <header className="flex items-center gap-2">
          <Link href="/progress" aria-label="Back to Progress" className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken">
            <BackIcon size={22} />
          </Link>
          <h1 className={pageTitle}>All exercises</h1>
        </header>

        <form method="get" role="search" aria-label="Search exercises" className="flex gap-2">
          <input key={q} name="q" type="search" maxLength={100} defaultValue={q} placeholder="Search by name" aria-label="Search exercises" className={input} />
          <button type="submit" className={secondaryButton}>
            Search
          </button>
        </form>

        {own.length > 0 && (
          <ul aria-label="Your exercises" className={`${panel} px-5 py-1`}>
            {own.map(({ id, name }) => (
              <li key={id} className="border-t border-line first:border-t-0">
                <Link
                  href={`/progress/exercises/${id}`}
                  className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 text-[0.9375rem] leading-5 font-bold hover:bg-ground"
                >
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
                  <ChevronIcon size={16} className="shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {offered.length > 0 && <StarterList names={offered} />}
        {isNew && <NewExercise key={q} name={q} />}
      </main>
      <DayWatch renderedDay={today} />
      <BottomTabs active="progress" />
    </>
  );
}
