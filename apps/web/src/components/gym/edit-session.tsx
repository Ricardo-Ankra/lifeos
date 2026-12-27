'use client';

import { useRouter } from 'next/navigation';
import { useId, useReducer, useRef, useState, useTransition, type ReactNode } from 'react';
import { deleteGymSessionAction, updateGymSessionAction } from '@/app/(app)/gym/actions';
import { logDayFor, type Day } from '@/domain/dates';
import type { FinishedSession, GymBook } from '@/domain/gym-book';
import { attempt, TRY_AGAIN } from '../attempt';
import { dayHref } from '../day-arrows';
import { dangerButton, darkButton, errorText, fieldLabel, input, noteText, pagePad, panel } from '../ui';
import { useOnline } from '../use-online';
import { OfflineNote } from '../week/plan-slot';
import { Confirm } from './confirm';
import { changeDraft, fromFinished } from './draft';
import { GymHeader } from './gym-header';
import { TodayLink } from './gym-link';
import { bookFor, type GymState, type GymStore } from './gym-store';
import { useGym } from './gym-sync';
import { SessionForm } from './session-form';

// The server's own rule and words.
function dayError(day: Day): string | null {
  if (day === '') return 'Enter a valid date.';
  return day > logDayFor(new Date()) ? 'Choose today or an earlier day.' : null;
}

/**
 * A finished session with everything about it open to change. Nothing is kept until Save.
 * `onSave` and `onDelete` give back what went wrong, or null.
 */
function SessionEditor({
  session,
  book,
  estimate,
  off = false,
  deleteQuestion,
  onSave,
  onDelete,
}: {
  session: FinishedSession;
  book: GymBook;
  /** The burn a blank field stands for now, when it was estimated. */
  estimate?: number;
  /** True while nothing can be saved or deleted. */
  off?: boolean;
  deleteQuestion: string;
  onSave: (session: FinishedSession) => Promise<ReactNode>;
  onDelete: () => Promise<ReactNode>;
}) {
  const id = useId();
  const [draft, change] = useReducer(changeDraft, null, () => fromFinished(session, book));
  const [day, setDay] = useState(session.day);
  const [dayRefused, setDayRefused] = useState(false);
  const dayInput = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<ReactNode>(null);
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(false);
  const [pending, start] = useTransition();
  const wrongDay = dayRefused ? dayError(day) : null;

  const run = (action: () => Promise<ReactNode>) =>
    start(async () => {
      setProblem(null);
      setProblem(await action());
    });

  const save = (finished: FinishedSession) => {
    if (dayError(day) !== null) {
      setDayRefused(true);
      // It is at the top of the screen, and Save at the bottom.
      dayInput.current?.focus();
      return;
    }
    run(() => onSave({ ...finished, day }));
  };

  return (
    <>
      <div className={`${panel} flex flex-col gap-1.5 p-4`}>
        <label className={fieldLabel}>
          Day
          <input
            ref={dayInput}
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            aria-invalid={wrongDay ? true : undefined}
            aria-describedby={wrongDay ? `${id}-day` : undefined}
            className={input}
          />
        </label>
        {wrongDay && (
          <p id={`${id}-day`} role="alert" className={errorText}>
            {wrongDay}
          </p>
        )}
      </div>
      <SessionForm
        draft={draft}
        onChange={change}
        mode="edit"
        figures={{ minutes: session.minutes, hard: session.hard, kcal: session.kcal }}
        estimate={estimate}
        submit={{ label: pending ? 'Saving' : 'Save', disabled: off || pending }}
        onFinish={save}
      />
      {problem !== null && (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl bg-danger-soft p-4 text-sm font-semibold text-danger">
          {problem}
        </div>
      )}
      {asking ? (
        <Confirm
          text={deleteQuestion}
          yes="Delete for good"
          disabled={off || pending}
          onYes={() => run(onDelete)}
          onNo={() => {
            setKept(true);
            setAsking(false);
          }}
        />
      ) : (
        <button
          type="button"
          // Back to where the question was asked from.
          autoFocus={kept}
          disabled={off || pending}
          onClick={() => setAsking(true)}
          className={`${dangerButton} self-center disabled:cursor-not-allowed disabled:opacity-55`}
        >
          Delete session
        </button>
      )}
    </>
  );
}

/** A session already saved, opened from its row on Today. Changing it needs a connection. */
export function EditSession({
  session,
  book,
  today,
}: {
  session: FinishedSession & { savedKcal: number };
  book: GymBook;
  today: Day;
}) {
  const { state, store } = useGym();
  const router = useRouter();
  const online = useOnline();
  // In place of this page, so Back does not return to figures that have changed since.
  const leaveFor = (day: Day) => router.replace(dayHref(day, logDayFor(new Date())));

  const save = async (changed: FinishedSession) => {
    const result = await attempt(() => updateGymSessionAction(changed), { error: TRY_AGAIN });
    if ('refused' in result) return result.refused;
    if ('error' in result) return result.error;
    store.offerBook(result.book, result.loadedAt);
    leaveFor(result.saved.day);
    return null;
  };
  const remove = async () => {
    const result = await attempt(() => deleteGymSessionAction(session.id), { error: TRY_AGAIN });
    if ('error' in result) return result.error;
    store.offerBook(result.book, result.loadedAt);
    leaveFor(session.day);
    return null;
  };

  return (
    <main className={`flex flex-1 flex-col gap-4 ${pagePad}`}>
      <GymHeader title="Edit session" backTo={session.day === today ? undefined : session.day} />
      <OfflineNote />
      {/* Held back until the page is running: a figure typed before that would show but not be saved. */}
      {state === null ? (
        <p className={`${panel} ${noteText} p-5`}>Opening</p>
      ) : (
        <SessionEditor
          session={session}
          book={book}
          estimate={session.kcal === undefined ? session.savedKcal : undefined}
          off={!online}
          deleteQuestion="Delete this session, its sets and any bests from them?"
          onSave={save}
          onDelete={remove}
        />
      )}
    </main>
  );
}

/** The refused session on this phone, opened from its refusal on Today. */
export function FixSession({
  session,
  message,
  state,
  store,
  onCorrected,
}: {
  session: FinishedSession;
  message: string;
  state: GymState;
  store: GymStore;
  onCorrected: (session: FinishedSession) => void;
}) {
  // The phone's book runs to today, so sets from after this session's day are left out of it.
  const [book] = useState((): GymBook => {
    const held = bookFor(state, null, session.day);
    const exercises = held.exercises.map((e) => (e.last && e.last.day > session.day ? { ...e, last: null } : e));
    return { ...held, exercises };
  });

  const save = async (changed: FinishedSession) => {
    if (store.correct(changed)) {
      onCorrected(changed);
      return null;
    }
    return (
      <>
        <p>This session has already been sent, so this change wasn&apos;t saved. Open it from Today to change it.</p>
        <TodayLink className={darkButton}>Open Today</TodayLink>
      </>
    );
  };
  const remove = () => {
    store.drop(session.id);
    // A whole page load, like the links here, so it works without a connection.
    window.location.replace('/today');
    // Never settles, so the buttons stay off until the page goes.
    return new Promise<never>(() => {});
  };

  return (
    <>
      <GymHeader title="Fix session" />
      <div className="flex flex-col gap-1 rounded-2xl bg-danger-soft px-4 py-3">
        <p className={errorText}>{message}</p>
        <p className={noteText}>It is kept on this phone. Save it to send it again.</p>
      </div>
      <SessionEditor
        session={session}
        book={book}
        deleteQuestion="Delete this session and its sets? It was never sent, so it can't be brought back."
        onSave={save}
        onDelete={remove}
      />
    </>
  );
}
