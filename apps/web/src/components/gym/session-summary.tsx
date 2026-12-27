import type { ReactNode } from 'react';
import { formatLogDay, type Day } from '@/domain/dates';
import { formatEnergy } from '@/domain/energy';
import type { FinishedSession } from '@/domain/gym-book';
import { NEW_BEST_NAMES } from '@/domain/strength-text';
import { errorText, noteText, pageTitle, panel, primaryButton, secondaryButton, sectionTitle } from '../ui';
import type { NewBest } from './draft';
import { GymLink, TodayLink } from './gym-link';
import type { GymState } from './gym-store';

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 border-t border-line first:border-t-0">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="text-right text-[0.9375rem] font-bold">{children}</dd>
    </div>
  );
}

/** What the session just finished came to. It follows the session from the phone to the server. */
export function SessionSummary({
  session,
  bests,
  state,
  today,
}: {
  session: FinishedSession;
  bests: NewBest[];
  state: GymState;
  today: Day;
}) {
  const waiting = state.waiting.find((w) => w.session.id === session.id);
  const saved = state.results[session.id];
  const sets = session.exercises.reduce((count, exercise) => count + exercise.sets.length, 0);

  // To the day it is on, once it is there. Until then to today, which opens without a connection.
  const pastDay = !waiting && session.day !== today ? session.day : undefined;

  let burn = 'on Today'; // sent by another tab, which got the answer
  if (saved) burn = `${formatEnergy(saved.kcal, 'kcal')}${saved.isEstimate ? ', estimated' : ''}`;
  else if (session.kcal !== undefined) burn = formatEnergy(session.kcal, 'kcal');
  else if (waiting) burn = 'worked out once sent';

  return (
    <>
      <header>
        <h1 tabIndex={-1} className={`${pageTitle} outline-none [overflow-wrap:anywhere]`}>
          {session.name}
        </h1>
        <div role="status">
          {!waiting && <p className="text-sm font-bold text-mint-ink">Saved</p>}
          {waiting?.refused === null && (
            <>
              <p className="text-sm font-bold">Waiting to send</p>
              {state.storageWorks && <p className={noteText}>It is kept on this phone until there is a connection.</p>}
            </>
          )}
          {waiting?.refused && (
            <>
              <p className={errorText}>{waiting.refused}</p>
              <p className={noteText}>The session is not saved yet. It is kept on this phone.</p>
              <GymLink fix={session.id} className={`${secondaryButton} mt-3`}>
                Fix
              </GymLink>
            </>
          )}
        </div>
      </header>
      <dl className={`${panel} px-5 py-2`}>
        <Figure label="Done">{`${sets} ${sets === 1 ? 'set' : 'sets'}`}</Figure>
        <Figure label="Time">{`${session.minutes} min`}</Figure>
        <Figure label="Burnt">{burn}</Figure>
      </dl>
      {bests.length > 0 && (
        <section aria-labelledby="new-bests" className={`${panel} flex flex-col gap-1 p-5`}>
          <h2 id="new-bests" className={sectionTitle}>
            {bests.length === 1 ? 'New best' : 'New bests'}
          </h2>
          <ul className="flex flex-col gap-1">
            {bests.map(({ exercise, kind }) => (
              <li key={`${exercise} ${kind}`} className="text-[0.9375rem] font-bold [overflow-wrap:anywhere]">
                {`${exercise}: ${NEW_BEST_NAMES[kind]}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      <TodayLink day={pastDay} className={`${primaryButton} w-full`}>
        Back to {pastDay ? formatLogDay(pastDay) : 'Today'}
      </TodayLink>
    </>
  );
}
