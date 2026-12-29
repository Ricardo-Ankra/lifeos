'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useReducer, useRef, useState, type ReactNode } from 'react';
import { deleteGymSessionAction, updateGymSessionAction } from '@/app/(app)/gym/actions';
import { logDayFor, type Day } from '@/domain/dates';
import type { FinishedSession, GymBook } from '@/domain/gym-book';
import { TRY_AGAIN } from '../attempt';
import { dayHref } from '../day-arrows';
import { settleWithin } from '../offline-queue';
import { dangerButton, darkButton, errorText, fieldLabel, input, noteText, pagePad, panel } from '../ui';
import { useOnline } from '../use-online';
import { OfflineNote } from '../week/plan-parts';
import { Confirm } from './confirm';
import { changeDraft, fromFinished } from './draft';
import { GymHeader } from './gym-header';
import { TodayLink } from './gym-link';
import { SEND_TIMEOUT_MS } from './gym-sender';
import { bookFor, type GymState, type GymStore } from './gym-store';
import { useGym } from './gym-sync';
import { SessionForm } from './session-form';

// The server's own rule and words.
function dayError(day: Day): string | null {
  if (day === '') return 'Enter a valid date.';
  return day > logDayFor(new Date()) ? 'Choose today or an earlier day.' : null;
}

/**
 * A finished session with everything about it open to change. Nothing is kept until Save, and
 * nothing can be changed while that is on its way, since the change would not be in it.
 * `onSave` and `onDelete` give back what went wrong. With null they have left the screen.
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
  // Not a transition: one waits for the action's own answer, so a request that hangs would never let go.
  const [pending, setPending] = useState<'Saving' | 'Deleting' | null>(null);
  const problemBox = useRef<HTMLDivElement>(null);
  const wrongDay = dayRefused ? dayError(day) : null;

  // The focus was lost to the wait, and what went wrong may be off the screen.
  useEffect(() => {
    if (problem !== null) problemBox.current?.focus();
  }, [problem]);

  const run = async (what: 'Saving' | 'Deleting', action: () => Promise<ReactNode>) => {
    setProblem(null);
    setPending(what);
    const wrong = await action();
    if (wrong === null) return;
    setProblem(wrong);
    setPending(null);
  };

  const save = (finished: FinishedSession) => {
    if (dayError(day) !== null) {
      setDayRefused(true);
      // It is at the top of the screen, and Save at the bottom.
      dayInput.current?.focus();
      return;
    }
    void run('Saving', () => onSave({ ...finished, day }));
  };

  return (
    <>
      {/* Outside the part that is off, which a screen reader does not read. */}
      <p role="status" className="sr-only">
        {pending}
      </p>
      <div inert={pending !== null} className="flex flex-col gap-4">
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
          submit={{ label: pending === 'Saving' ? 'Saving' : 'Save', disabled: off || pending !== null }}
          onFinish={save}
        />
        {problem !== null && (
          <div
            ref={problemBox}
            role="alert"
            tabIndex={-1}
            className="flex flex-col items-start gap-3 rounded-2xl bg-danger-soft p-4 text-sm font-semibold text-danger outline-none"
          >
            {problem}
          </div>
        )}
        {asking ? (
          <Confirm
            text={deleteQuestion}
            yes={pending === 'Deleting' ? 'Deleting' : 'Delete for good'}
            disabled={off || pending !== null}
            onYes={() => void run('Deleting', onDelete)}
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
            disabled={off || pending !== null}
            onClick={() => setAsking(true)}
            className={`${dangerButton} self-center disabled:cursor-not-allowed disabled:opacity-55`}
          >
            Delete session
          </button>
        )}
      </div>
    </>
  );
}

/** Gives up after a while. Saving and deleting are both safe to repeat, and an answer after that is let go. */
const inTime = <T,>(call: () => Promise<T>) =>
  settleWithin<T | { error: string }>(SEND_TIMEOUT_MS, call, { error: TRY_AGAIN });

export type SavedToEdit = { session: FinishedSession & { savedKcal: number }; book: GymBook };

/**
 * A session already saved, opened from its row on Today, or null for one that is not there.
 * Changing it needs a connection.
 */
export function EditSession({ saved, today }: { saved: SavedToEdit | null; today: Day }) {
  // As it was opened. A delete that is answered late draws the page again without the session, which
  // must not take away what is on the screen.
  const [opened] = useState(saved);
  if (opened) return <EditSaved {...opened} today={today} />;
  return (
    <main className={`flex flex-1 flex-col gap-4 ${pagePad}`}>
      <GymHeader title="Edit session" />
      <p className={`${panel} ${noteText} p-5`}>That session no longer exists.</p>
    </main>
  );
}

function EditSaved({ session, book, today }: SavedToEdit & { today: Day }) {
  const { state, store } = useGym();
  const router = useRouter();
  const online = useOnline();
  // In place of this page, so Back does not return to figures that have changed since.
  const leaveFor = (day: Day) => router.replace(dayHref(day, logDayFor(new Date())));

  const save = async (changed: FinishedSession) => {
    const result = await inTime(() => updateGymSessionAction(changed));
    if ('refused' in result) return result.refused;
    if ('error' in result) return result.error;
    store.offerBook(result.book, result.loadedAt);
    leaveFor(result.saved.day);
    return null;
  };
  const remove = async () => {
    const result = await inTime(() => deleteGymSessionAction(session.id));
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

const changedElsewhere = (
  <>
    <p>This session was changed or sent from another screen, so this change wasn&apos;t saved.</p>
    <TodayLink className={darkButton}>Open Today</TodayLink>
  </>
);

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
    return changedElsewhere;
  };
  const remove = async () => {
    if (!store.drop(session.id)) return changedElsewhere;
    // A whole page load, like the links here, so it works without a connection.
    window.location.replace('/today');
    return null;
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
