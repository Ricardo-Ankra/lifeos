'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import {
  removePlannedWorkoutAction,
  skipPlannedWorkoutAction,
  undoWorkoutDoneAction,
  unskipPlannedWorkoutAction,
} from '@/app/(app)/week/workout-actions';
import type { Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { DoneView, PlannedWorkoutView } from '@/server/planned-workouts';
import { attempt, TRY_AGAIN } from '../attempt';
import { WorkoutEditor } from '../entry-forms';
import { GymLink } from '../gym/gym-link';
import { useGym } from '../gym/gym-sync';
import { useToday } from '../gym/use-clock';
import { CloseIcon } from '../icons';
import { timedHref, timedKindOf } from '../timed/timed-address';
import { useOfflineQueue } from '../offline-queue';
import { dangerButton, errorText, primaryPair, quietButton, secondaryPair } from '../ui';
import { useOnline } from '../use-online';
import { WaitingToSync } from '../week/plan-parts';
import { ChangePlannedForm } from './change-planned-form';
import { MarkDoneForm } from './mark-done-form';
import { burnText } from './planned-text';
import { rowState, type RowState } from './row-state';

const CHIPS = {
  done: 'Done',
  inProgress: 'In progress',
  sending: 'Waiting to send',
  skipped: 'Skipped',
} as const;

/** What has become of a plan, in words; nothing for one still to come. */
function StateChip({ state }: { state: RowState }) {
  if (state.kind === 'queued') {
    return (
      <span className="ml-2">
        <WaitingToSync />
      </span>
    );
  }
  if (state.kind === 'refused' || (state.kind === 'open' && !state.missed)) return null;
  const tone = state.kind === 'done' ? 'bg-mint-soft text-mint-ink' : 'bg-sunken text-muted';
  return (
    <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ${tone}`}>
      {state.kind === 'open' ? 'Not done' : CHIPS[state.kind]}
    </span>
  );
}

const openable =
  '-ml-2 block min-h-12 min-w-0 flex-1 rounded-2xl px-2 py-1 text-left transition-colors hover:bg-ground';

const entryOf = ({ workoutId, ...workout }: DoneView) => ({ ...workout, id: workoutId, at: null });

/**
 * One planned workout: what it is and what it should burn, or did once it is done, and what can be done with it
 * now. Under ⋯ are Change, Skip and Remove, Mark done without sets for a gym session, and Log with times for a
 * run or Hyrox.
 */
export function PlannedRow({
  item,
  unit,
  today: drawnOn,
  drawnAt,
}: {
  item: PlannedWorkoutView;
  unit: EnergyUnit;
  today: Day;
  drawnAt: number;
}) {
  // A copy drawn yesterday would offer to start yesterday's session, and it would be dated today.
  const today = useToday(drawnOn);
  const online = useOnline();
  const queue = useOfflineQueue();
  const { state: gym } = useGym();
  const state = rowState(item, { today, drawnAt }, gym, queue.pending(item.id));
  const [open, setOpen] = useState<'menu' | 'change' | 'markDone' | 'workout' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const off = busy || !online;
  // An old refusal does not belong to what is opened next.
  const show = (next: typeof open) => {
    setOpen(next);
    setError(null);
  };
  /** For a panel to close itself. A late answer does not close what was opened since. */
  const closes = (panel: typeof open) => () => setOpen((now) => (now === panel ? null : now));

  const run = (change: () => Promise<{ error?: string } | null>) =>
    start(async () => {
      setError(null);
      const result = await change();
      setError(result?.error ?? null);
    });
  // Skip works offline too: it waits in the queue until the connection returns.
  const skip = () =>
    run(() =>
      queue.sendOrQueue({ kind: 'workoutSkip', plannedId: item.id }, () => skipPlannedWorkoutAction(item.id)),
    );
  const unskip = () => run(() => attempt(() => unskipPlannedWorkoutAction(item.id), { error: TRY_AGAIN }));
  const remove = () => run(() => attempt(() => removePlannedWorkoutAction(item.id), { error: TRY_AGAIN }));
  const undoDone = () =>
    run(async () => {
      await queue.withdraw(item.id);
      return attempt(() => undoWorkoutDoneAction(item.id), { error: TRY_AGAIN });
    });

  if (item.done && open === 'workout') {
    return (
      <li className="border-t border-line first:border-t-0">
        <WorkoutEditor entry={entryOf(item.done)} onClose={closes('workout')} />
      </li>
    );
  }

  // An open form has its own button, so the row's steps aside.
  const action = state.kind === 'open' && open !== 'change' && open !== 'markDone' ? state.action : null;
  const timedKind = timedKindOf(item);
  // A session started from the plan has no Undo: its sets only go when it is deleted from its own screen.
  const undo =
    state.kind === 'skipped'
      ? { label: `Undo skipping ${item.name}`, run: unskip }
      : state.kind === 'done' && item.done?.link !== 'started'
        ? { label: `Undo done for ${item.name}`, run: undoDone }
        : null;
  const about = (
    <>
      <span className="block text-[0.9375rem] leading-5 font-bold [overflow-wrap:anywhere]">{item.name}</span>
      <span className="block text-xs leading-5 font-semibold text-muted">
        {burnText(item.done ?? item, unit)}
        <StateChip state={state} />
      </span>
      {state.kind === 'refused' && <span className={`block ${errorText}`}>Couldn&apos;t be sent</span>}
    </>
  );

  return (
    <li className="border-t border-line first:border-t-0" aria-busy={busy}>
      <div className="flex min-h-16 items-center gap-3 py-2">
        {!item.done ? (
          <div className="min-w-0 flex-1">{about}</div>
        ) : item.done.gymSessionId || item.done.timed ? (
          <Link
            href={item.done.gymSessionId ? `/gym/${item.done.gymSessionId}` : `/timed/${item.done.workoutId}`}
            className={openable}
          >
            <span className="sr-only">Open </span>
            {about}
          </Link>
        ) : (
          <button type="button" onClick={() => show('workout')} className={openable}>
            <span className="sr-only">Open </span>
            {about}
          </button>
        )}
        {(action === 'start' || action === 'log') && (
          <GymLink
            plan={{ id: item.id, name: item.name }}
            // Today belongs at the plain address, the one saved for use without a connection.
            day={action === 'log' ? item.day : undefined}
            label={`${action === 'log' ? 'Log' : 'Start'} ${item.name}`}
            className={`${primaryPair} min-w-16 shrink-0`}
          >
            {action === 'log' ? 'Log' : 'Start'}
          </GymLink>
        )}
        {action === 'markDone' && (
          <button
            type="button"
            aria-label={`Mark done: ${item.name}`}
            disabled={busy}
            onClick={() => show('markDone')}
            className={`${primaryPair} shrink-0`}
          >
            Mark done
          </button>
        )}
        {state.kind === 'refused' && (
          <GymLink fix={state.sessionId} label={`Fix ${item.name}`} className={`${secondaryPair} min-w-16 shrink-0`}>
            Fix
          </GymLink>
        )}
        {state.kind === 'open' && (
          <button
            type="button"
            aria-label={`More for ${item.name}`}
            aria-expanded={open !== null}
            disabled={busy}
            onClick={() => show(open === null ? 'menu' : null)}
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-lg font-bold text-ink hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-55"
          >
            {open === null ? <span aria-hidden="true">⋯</span> : <CloseIcon size={20} />}
          </button>
        )}
        {undo && (
          <button
            type="button"
            aria-label={busy ? undefined : undo.label}
            disabled={off}
            onClick={undo.run}
            className={`${secondaryPair} shrink-0`}
          >
            {busy ? 'Undoing' : 'Undo'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={`${errorText} pb-2`}>
          {error}
        </p>
      )}
      {state.kind === 'open' && open === 'menu' && (
        <div className="-mx-2 flex flex-wrap items-center pb-2">
          {item.kind === 'gym' && action !== null && (
            <button type="button" disabled={busy} onClick={() => show('markDone')} className={quietButton}>
              Mark done without sets
            </button>
          )}
          {timedKind && action !== null && (
            <Link
              href={timedHref({ day: item.day < today ? item.day : undefined, kind: timedKind, plan: { id: item.id, name: item.name } })}
              className={quietButton}
            >
              Log with times
            </Link>
          )}
          <button type="button" disabled={off} onClick={() => show('change')} className={quietButton}>
            Change
          </button>
          <button type="button" disabled={busy} onClick={skip} className={quietButton}>
            Skip
          </button>
          <button type="button" disabled={off} onClick={remove} className={dangerButton}>
            Remove
          </button>
        </div>
      )}
      {state.kind === 'open' && open === 'change' && <ChangePlannedForm item={item} today={today} onClose={closes('change')} />}
      {state.kind === 'open' && open === 'markDone' && (
        <MarkDoneForm item={item} saving={busy} start={start} onClose={closes('markDone')} />
      )}
    </li>
  );
}
