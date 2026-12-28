'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { logDayFor, type Day } from '@/domain/dates';
import { DEFAULT_SESSION_NAME, type FinishedSession, type GymBook, type SessionRecord } from '@/domain/gym-book';
import { darkButton, noteText, pagePad, panel } from '../ui';
import { draftBests, startDraft, type NewBest } from './draft';
import { FixSession } from './edit-session';
import { GymHeader } from './gym-header';
import { GymLink } from './gym-link';
import { bookFor, type GymState } from './gym-store';
import { useGym } from './gym-sync';
import { SessionForm } from './session-form';
import { SessionSummary } from './session-summary';
import { StartList } from './start-list';
import { useClock } from './use-clock';

function Warning({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
      {children}
    </p>
  );
}

type Refused = { session: FinishedSession; message: string };

/**
 * The refused session the address asks for with `?fix=`, or null. Read from the address here and not on
 * the server, because without a connection this page is the saved copy of plain /gym.
 */
function refusedToFix({ waiting }: GymState): Refused | null {
  const id = new URLSearchParams(window.location.search).get('fix');
  const found = waiting.find(({ session, refused }) => session.id === id && refused !== null);
  return found ? { session: found.session, message: found.refused! } : null;
}

/**
 * The session screen: the summary of the session just finished, else a refused one to fix, else the
 * session in progress, else the list to start one from. `pastDay` is a day gone by to log for, and
 * `book` then ends at that day.
 */
export function GymScreen({ book, loadedAt, pastDay }: { book: GymBook; loadedAt: number; pastDay: Day | null }) {
  const { state, store, sendAll } = useGym();
  const today = useClock(() => logDayFor(new Date()));
  const [done, setDone] = useState<{ session: FinishedSession; bests: NewBest[] } | null>(null);
  // Looked up once, so what is being corrected stays on the screen if another tab sends the session.
  const [fixing, setFixing] = useState<Refused | null>();
  if (state !== null && fixing === undefined) setFixing(refusedToFix(state));
  const main = useRef<HTMLElement>(null);

  // Before the first paint, so the list never shows from an older book and then changes.
  useLayoutEffect(() => {
    if (pastDay === null) store.offerBook(book, loadedAt);
  }, [store, book, loadedAt, pastDay]);

  const draft = state?.draft ?? null;
  // One session at a time, so another day has to wait for the one in progress.
  const busy = draft !== null && pastDay !== null && draft.day !== pastDay;
  let view: 'summary' | 'fix' | 'busy' | 'session' | 'start' | null = 'start';
  if (state === null || today === null) view = null;
  else if (done) view = 'summary';
  else if (fixing) view = 'fix';
  else if (draft) view = busy ? 'busy' : 'session';
  const lastView = useRef(view);
  useEffect(() => {
    const before = lastView.current;
    lastView.current = view;
    if (before === null || before === view) return;
    // Another screen in the same page: start at its top, with its title read out.
    window.scrollTo(0, 0);
    main.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, [view]);

  const start = (copy: SessionRecord | null) => {
    // The day now, not the day the page was drawn: the phone may have had it open since yesterday.
    const now = new Date();
    const day = pastDay ?? logDayFor(now);
    store.start(
      startDraft({
        id: crypto.randomUUID(),
        now,
        day,
        live: pastDay === null,
        book: bookFor(store.getState(), pastDay === null ? null : book, day),
        copy,
      }),
    );
  };

  const screen = () => {
    if (state === null || today === null) {
      return (
        <>
          <GymHeader title="Gym session" day={pastDay} />
          <p className={`${panel} ${noteText} p-5`}>Opening</p>
        </>
      );
    }
    if (done) return <SessionSummary session={done.session} bests={done.bests} state={state} today={today} />;
    if (fixing) {
      return (
        <FixSession
          {...fixing}
          state={state}
          store={store}
          onCorrected={(session) => {
            setDone({ session, bests: [] });
            sendAll();
          }}
        />
      );
    }
    if (draft && busy) {
      return (
        <>
          <GymHeader title="Log a session" day={pastDay} />
          <section aria-label="Session in progress" className={`${panel} flex flex-col items-start gap-4 p-5`}>
            <p className="text-[0.9375rem] font-bold [overflow-wrap:anywhere]">
              Finish or discard {draft.name.trim() || DEFAULT_SESSION_NAME} first.
            </p>
            <GymLink className={darkButton}>Continue</GymLink>
          </section>
        </>
      );
    }
    if (draft) {
      // One left open since an earlier day says so, because that is the day it is saved on.
      const otherDay = draft.day === today ? null : draft.day;
      return (
        <>
          <GymHeader title="Gym session" day={otherDay} />
          <SessionForm
            key={draft.id}
            draft={draft}
            mode="live"
            otherDay={otherDay}
            onChange={store.change}
            onFinish={(session) => {
              setDone({ session, bests: draftBests(draft) });
              store.finish(session);
              sendAll();
            }}
            onDiscard={() => store.discard(draft.id)}
          />
        </>
      );
    }
    return (
      <>
        <GymHeader title={pastDay === null ? 'Start a session' : 'Log a session'} day={pastDay} />
        <StartList
          sessions={bookFor(state, pastDay === null ? null : book, pastDay ?? today).starts}
          onStart={start}
        />
      </>
    );
  };

  // What is held only in memory: the session on the screen, or finished ones not yet sent.
  const atRisk = state !== null && !state.storageWorks && (draft !== null || state.waiting.length > 0);
  return (
    <main ref={main} className={`flex flex-1 flex-col gap-4 ${pagePad}`}>
      {atRisk && <Warning>This phone isn&apos;t letting LifeOS save. If the app closes, this session is lost.</Warning>}
      {state?.unreadable && (
        <Warning>A session saved on this phone couldn&apos;t be read, so it isn&apos;t shown.</Warning>
      )}
      {screen()}
    </main>
  );
}
