'use client';

import { useState, useTransition } from 'react';
import { copyLastWeekWorkoutsAction } from '@/app/(app)/week/workout-actions';
import type { Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { DayWorkouts, PastSession } from '@/server/planned-workouts';
import { attempt, TRY_AGAIN } from '../attempt';
import { CloseIcon, PlusIcon } from '../icons';
import { errorText, noteText, panel, secondaryButton, sectionTitle } from '../ui';
import { useOnline } from '../use-online';
import { AddPlannedForm } from './add-planned-form';
import { PlannedRow } from './planned-row';
import { alsoDoneText } from './planned-text';

/** One day's workouts: those planned, a form to plan another, and what was done without a plan. */
export function WorkoutsPanel({
  workouts,
  pastSessions,
  days,
  weightKg,
  unit,
  today,
  drawnAt,
}: {
  workouts: DayWorkouts;
  pastSessions: PastSession[];
  days: Day[];
  weightKg: number;
  unit: EnergyUnit;
  today: Day;
  /** When the page was drawn, by the server's clock. */
  drawnAt: number;
}) {
  const online = useOnline();
  const [adding, setAdding] = useState(false);
  const titleId = `workouts-${workouts.day}`;
  const alsoDone = alsoDoneText(workouts.alsoDone);
  // A day gone by takes no new plan: what was done on it is logged on Today.
  const open = workouts.day >= today;
  return (
    <section aria-labelledby={titleId} className={`${panel} px-5 pt-2 pb-2`}>
      <div className="flex min-h-12 items-center justify-between gap-3">
        <h2 id={titleId} className={sectionTitle}>
          Workouts
        </h2>
        {open && (
          <button
            type="button"
            aria-label="Add a workout"
            aria-expanded={adding}
            disabled={!online && !adding}
            onClick={() => setAdding(!adding)}
            className="-mr-2 grid size-11 place-items-center rounded-full text-ink hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-55"
          >
            {adding ? <CloseIcon size={20} /> : <PlusIcon size={20} />}
          </button>
        )}
      </div>
      {open && adding && (
        <AddPlannedForm
          pastSessions={pastSessions}
          days={days.filter((d) => d >= today)}
          selectedDay={workouts.day}
          weightKg={weightKg}
          onClose={() => setAdding(false)}
        />
      )}
      {workouts.planned.length > 0 && (
        <ul>
          {workouts.planned.map((item) => (
            // Keyed by status too, so a skip or an undo closes what was open on the row.
            <PlannedRow key={`${item.id}:${item.status}`} item={item} unit={unit} today={today} drawnAt={drawnAt} />
          ))}
        </ul>
      )}
      {workouts.planned.length === 0 && !alsoDone && <p className={`${noteText} pb-2`}>Nothing planned.</p>}
      {alsoDone && (
        <p
          className={`${noteText} py-2 [overflow-wrap:anywhere] ${workouts.planned.length > 0 ? 'border-t border-line' : ''}`}
        >
          {alsoDone}
        </p>
      )}
    </section>
  );
}

/** Copies last week's planned workouts into this empty week. Disabled while it runs, so a double tap copies once. */
export function CopyWorkoutsButton({ weekStart }: { weekStart: Day }) {
  const online = useOnline();
  const [error, setError] = useState<string | null>(null);
  const [copying, start] = useTransition();
  const copy = () =>
    start(async () => {
      const result = await attempt(() => copyLastWeekWorkoutsAction(weekStart), { error: TRY_AGAIN });
      setError(result.error ?? null);
    });
  return (
    <div className="flex flex-col gap-2">
      <button type="button" disabled={copying || !online} onClick={copy} className={`${secondaryButton} self-start`}>
        {copying ? 'Copying' : "Copy last week's workouts"}
      </button>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </div>
  );
}
