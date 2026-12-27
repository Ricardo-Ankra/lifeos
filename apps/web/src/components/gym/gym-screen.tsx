'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { formatLongDay, logDayFor, type Day } from '@/domain/dates';
import type { FinishedSession, GymBook, SessionRecord } from '@/domain/gym-book';
import { BackIcon } from '../icons';
import { noteText, pagePad, pageTitle, panel } from '../ui';
import { draftBests, startDraft, type NewBest } from './draft';
import { TodayLink } from './gym-link';
import { bookFor } from './gym-store';
import { useGym } from './gym-sync';
import { SessionForm } from './session-form';
import { SessionSummary } from './session-summary';
import { StartList } from './start-list';
import { useClock } from './use-clock';

function Header({ title, day }: { title: string; day: Day | null }) {
  return (
    <header className="flex items-center gap-2">
      <TodayLink
        label="Back to Today"
        className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-sunken"
      >
        <BackIcon size={22} />
      </TodayLink>
      <div className="min-w-0">
        <h1 tabIndex={-1} className={`${pageTitle} outline-none`}>
          {title}
        </h1>
        {day !== null && <p className="text-sm font-semibold text-muted">{formatLongDay(day)}</p>}
      </div>
    </header>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
      {children}
    </p>
  );
}

/**
 * The session screen: the summary of the session just finished, else the session in progress, else
 * the list to start one from. `pastDay` is a day gone by to log for, and `book` then ends at that day.
 */
export function GymScreen({ book, loadedAt, pastDay }: { book: GymBook; loadedAt: number; pastDay: Day | null }) {
  const { state, store, sendAll } = useGym();
  const today = useClock(() => logDayFor(new Date()));
  const [done, setDone] = useState<{ session: FinishedSession; bests: NewBest[] } | null>(null);
  const main = useRef<HTMLElement>(null);

  // Before the first paint, so the list never shows from an older book and then changes.
  useLayoutEffect(() => {
    if (pastDay === null) store.offerBook(book, loadedAt);
  }, [store, book, loadedAt, pastDay]);

  const draft = state?.draft ?? null;
  const view = state === null || today === null ? null : done ? 'summary' : draft ? 'session' : 'start';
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
          <Header title="Gym session" day={pastDay} />
          <p className={`${panel} ${noteText} p-5`}>Opening</p>
        </>
      );
    }
    if (done) return <SessionSummary session={done.session} bests={done.bests} state={state} />;
    if (draft) {
      return (
        <>
          <Header title="Gym session" day={draft.live ? null : draft.day} />
          <SessionForm
            key={draft.id}
            draft={draft}
            mode="live"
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
        <Header title={pastDay === null ? 'Start a session' : 'Log a session'} day={pastDay} />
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
