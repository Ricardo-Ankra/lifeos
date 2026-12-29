'use client';

import { useState, useTransition } from 'react';
import {
  removePlannedWorkoutAction,
  skipPlannedWorkoutAction,
  unskipPlannedWorkoutAction,
} from '@/app/(app)/week/workout-actions';
import type { Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { PlannedWorkoutView } from '@/server/planned-workouts';
import { attempt, TRY_AGAIN } from '../attempt';
import { CloseIcon } from '../icons';
import { useOfflineQueue } from '../offline-queue';
import { dangerButton, errorText, quietButton, secondaryPair } from '../ui';
import { useOnline } from '../use-online';
import { WaitingToSync } from '../week/plan-parts';
import { ChangePlannedForm } from './change-planned-form';
import { burnText } from './planned-text';

const chip = 'ml-2 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap';

/** What has become of a plan, in words; nothing for one still to come. */
function StateChip({ item, today }: { item: PlannedWorkoutView; today: Day }) {
  if (item.status === 'done') return <span className={`${chip} bg-mint-soft text-mint-ink`}>Done</span>;
  if (item.status === 'planned' && item.day >= today) return null;
  return <span className={`${chip} bg-sunken text-muted`}>{item.status === 'skipped' ? 'Skipped' : 'Not done'}</span>;
}

/**
 * One planned workout: what it is, what it should burn and, under ⋯, Change, Skip and Remove.
 * A skipped one offers only Undo. A skip that waits for a connection leaves no buttons.
 */
export function PlannedRow({ item, unit, today }: { item: PlannedWorkoutView; unit: EnergyUnit; today: Day }) {
  const online = useOnline();
  const queue = useOfflineQueue();
  const waiting = queue.pending(item.id);
  const [open, setOpen] = useState<'menu' | 'change' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const off = busy || !online;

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

  return (
    <li className="border-t border-line first:border-t-0" aria-busy={busy}>
      <div className="flex min-h-16 items-center gap-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-[0.9375rem] leading-5 font-bold [overflow-wrap:anywhere]">{item.name}</p>
          <p className="text-xs leading-5 font-semibold text-muted">
            {burnText(item, unit)}
            <StateChip item={item} today={today} />
            {waiting && (
              <span className="ml-2">
                <WaitingToSync />
              </span>
            )}
          </p>
        </div>
        {!waiting && item.status === 'planned' && (
          <button
            type="button"
            aria-label={`More for ${item.name}`}
            aria-expanded={open !== null}
            onClick={() => {
              setOpen(open === null ? 'menu' : null);
              setError(null);
            }}
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-lg font-bold text-ink hover:bg-sunken"
          >
            {open === null ? <span aria-hidden="true">⋯</span> : <CloseIcon size={20} />}
          </button>
        )}
        {!waiting && item.status === 'skipped' && (
          <button
            type="button"
            aria-label={`Undo skipping ${item.name}`}
            disabled={off}
            onClick={unskip}
            className={`${secondaryPair} shrink-0`}
          >
            Undo
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={`${errorText} pb-2`}>
          {error}
        </p>
      )}
      {!waiting && item.status === 'planned' && open === 'menu' && (
        <div className="-mx-2 flex flex-wrap items-center pb-2">
          <button type="button" disabled={off} onClick={() => setOpen('change')} className={quietButton}>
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
      {!waiting && item.status === 'planned' && open === 'change' && (
        <ChangePlannedForm item={item} today={today} onClose={() => setOpen(null)} />
      )}
    </li>
  );
}
