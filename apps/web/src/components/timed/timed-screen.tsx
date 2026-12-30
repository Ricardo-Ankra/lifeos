'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { deleteTimedAction } from '@/app/(app)/timed/actions';
import type { Day } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { DIVISION_NAMES, eventName, variationsOf, type PlacedResult } from '@/domain/timed';
import { distanceText, paceText, timeText } from '@/domain/timed-text';
import type { TimedWorkout } from '@/server/timed';
import { attempt, TRY_AGAIN } from '../attempt';
import { Confirm } from '../gym/confirm';
import { GymHeader } from '../gym/gym-header';
import { TodayLink } from '../gym/gym-link';
import { dangerButton, errorText, noteText, pagePad, panel, primaryButton, secondaryButton, sectionTitle } from '../ui';
import { useOnline } from '../use-online';
import { formOf, type LastStations } from './form-state';
import { TimedFormPanel } from './timed-form';

function Figure({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
      <dt className="min-w-0 text-sm font-semibold">
        <span className="block">{label}</span>
        {note && <span className="block text-xs font-semibold text-muted">{note}</span>}
      </dt>
      <dd className="shrink-0 text-right text-[0.9375rem] font-bold">{children}</dd>
    </div>
  );
}

/** What one time was over: "Sled push" and "50 m at 152 kg". */
function nameOf(result: PlacedResult, kind: TimedWorkout['kind']): { label: string; note?: string } {
  const { event, metres, seconds, position } = result;
  if (event === 'sim') return { label: 'Whole time', note: result.division ? DIVISION_NAMES[result.division] : undefined };
  if (event !== 'run') return { label: eventName(event), note: variationsOf(result)[0]?.label };
  const pace = paceText(metres!, seconds);
  if (kind === 'sim') return { label: `Run ${(position + 1) / 2}`, note: pace };
  if (kind === 'run' && position > 0) return { label: `Fastest ${distanceText(metres!)}`, note: pace };
  return { label: kind === 'run' ? distanceText(metres!) : `Run, ${distanceText(metres!)}`, note: pace };
}

/** A saved run, Hyrox session or sim, to look at, change or delete. */
export function TimedScreen({ workout, today, last, unit }: { workout: TimedWorkout; today: Day; last: LastStations; unit: EnergyUnit }) {
  const router = useRouter();
  const online = useOnline();
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [form, setForm] = useState(() => formOf(workout));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const { id, kind, name, day, minutes, kcal, isEstimate, results, newBests } = workout;
  const pastDay = day === today ? undefined : day;

  const remove = () =>
    start(async () => {
      setError(null);
      const result = await attempt(() => deleteTimedAction(id), { error: TRY_AGAIN });
      if (result.error) setError(result.error);
      else router.replace(pastDay ? `/today?day=${pastDay}` : '/today');
    });

  if (mode === 'edit') {
    return (
      <main className={`flex flex-1 flex-col gap-5 ${pagePad} pb-8`}>
        <GymHeader title="Change workout" day={day} backTo={pastDay} />
        <TimedFormPanel id={id} form={form} onChange={setForm} today={today} last={last} editing onSaved={() => setMode('view')} />
        <button type="button" onClick={() => setMode('view')} className={`${secondaryButton} w-full`}>
          Cancel
        </button>
      </main>
    );
  }

  return (
    <main className={`flex flex-1 flex-col gap-5 ${pagePad} pb-8`}>
      <GymHeader title={name} day={day} backTo={pastDay} />
      {newBests.length > 0 && (
        <section aria-labelledby="new-bests" className="flex flex-col gap-1 rounded-panel bg-mint-soft p-5 text-mint-ink">
          <h2 id="new-bests" className={sectionTitle}>
            {newBests.length === 1 ? 'New best' : 'New bests'}
          </h2>
          <ul className="flex flex-col gap-1">
            {newBests.map((best) => (
              <li key={best} className="text-[0.9375rem] font-bold">
                {best}
              </li>
            ))}
          </ul>
        </section>
      )}
      <dl aria-label="Times" className={`${panel} px-5 py-2`}>
        {results.map((result) => (
          <Figure key={result.position} {...nameOf(result, kind)}>
            {timeText(result.seconds)}
          </Figure>
        ))}
      </dl>
      <dl className={`${panel} px-5 py-2`}>
        {kind === 'hyrox' && <Figure label="Whole session">{`${minutes} min`}</Figure>}
        <Figure label="Burnt">{`${formatEnergy(kcal, unit)}${isEstimate ? ', estimated' : ''}`}</Figure>
      </dl>
      <TodayLink day={pastDay} className={`${primaryButton} w-full`}>
        Done
      </TodayLink>
      {mode === 'delete' ? (
        <Confirm text={`Delete ${name} and its times?`} yes={busy ? 'Deleting' : 'Delete for good'} disabled={busy || !online} onYes={remove} onNo={() => setMode('view')} />
      ) : (
        <div className="flex justify-center gap-2">
          <button
            type="button"
            disabled={!online}
            onClick={() => {
              setForm(formOf(workout));
              setMode('edit');
            }}
            className={secondaryButton}
          >
            Change
          </button>
          <button type="button" disabled={!online} onClick={() => setMode('delete')} className={dangerButton}>
            Delete
          </button>
        </div>
      )}
      {!online && <p className={`${noteText} text-center`}>You&apos;re offline. It can be changed once you have a connection.</p>}
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </main>
  );
}
