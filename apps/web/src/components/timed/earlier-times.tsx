'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { addEarlierTimeAction, deleteEarlierTimeAction, type EarlierResult } from '@/app/(app)/progress/times/actions';
import type { Day } from '@/domain/dates';
import { isStation, RUN_TARGETS, STATION_INFO, type Division, type TimedEvent, type TimedResult } from '@/domain/timed';
import { readTime } from '@/domain/timed-text';
import { typedNumber } from '@/domain/typed-number';
import { attempt, TRY_AGAIN } from '../attempt';
import { TrashIcon } from '../icons';
import { errorText, fieldLabel, input, noteText, primaryButton } from '../ui';
import { Box, DivisionChoice, TimeBox } from './fields';

const FAILED: EarlierResult = { errors: { form: TRY_AGAIN } };

/** Adds a best from before LifeOS, for one event. */
export function EarlierTimeForm({ event, today }: { event: TimedEvent; today: Day }) {
  const station = isStation(event) ? STATION_INFO[event] : null;
  const blank = { target: '5000', amount: station ? String(station.standard) : '', weight: '', division: '' as Division | '', time: '', day: '' };
  const [typed, setTyped] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [added, setAdded] = useState(false);
  const [saving, start] = useTransition();
  const set = (change: Partial<typeof typed>) => {
    setTyped({ ...typed, ...change });
    setAdded(false);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const wrong: Record<string, string> = {};
    const amount = typedNumber(typed.amount);
    const weight = typedNumber(typed.weight);
    const seconds = readTime(typed.time);
    if (!seconds) wrong.time = 'Enter the time, such as 24:31.';
    if (!typed.day) wrong.day = 'Choose the day.';
    if (event === 'sim' && !typed.division) wrong.division = 'Choose a division.';
    if (station && !(Number.isInteger(amount) && amount >= 1)) {
      wrong.amount = station.measure === 'metres' ? 'Enter whole metres.' : 'Enter the reps, up to 1,000.';
    }
    if (station?.weights && !(weight >= 0 && weight <= 500)) wrong.weight = 'Enter a weight from 0 to 500 kg.';
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;

    const result: TimedResult = {
      event,
      metres: event === 'run' ? Number(typed.target) : station?.measure === 'metres' ? amount : null,
      reps: station?.measure === 'reps' ? amount : null,
      weightKg: station?.weights ? weight : null,
      division: event === 'sim' ? typed.division || null : null,
      seconds: seconds!,
    };
    start(async () => {
      const { errors: refused } = await attempt(() => addEarlierTimeAction({ ...result, day: typed.day }), FAILED);
      if (refused) return setErrors(refused);
      setTyped(blank);
      setAdded(true);
    });
  };

  const alert = errors.form ?? errors.results ?? errors.metres ?? errors.reps ?? errors.seconds;
  return (
    <form onSubmit={submit} noValidate aria-label="Add an earlier time" className="flex flex-col gap-4">
      <p className={noteText}>A time from before you used LifeOS. It counts for your bests, not as a workout.</p>
      <div className="grid grid-cols-2 items-start gap-2">
        {event === 'run' && (
          <label className={fieldLabel}>
            Distance
            <select value={typed.target} onChange={(e) => set({ target: e.target.value })} className={input}>
              {RUN_TARGETS.map((t) => (
                <option key={t.metres} value={t.metres}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {event === 'sim' && <DivisionChoice value={typed.division} error={errors.division} onChange={(division) => set({ division })} />}
        {station && (
          <Box label={station.measure === 'metres' ? 'Metres' : 'Reps'} inputMode="numeric" value={typed.amount} error={errors.amount} onChange={(amount) => set({ amount })} />
        )}
        {station?.weights && (
          <Box label={station.perHand ? 'Kg a hand' : 'Kg'} inputMode="decimal" value={typed.weight} error={errors.weight} onChange={(weight) => set({ weight })} />
        )}
        <TimeBox label="Time" value={typed.time} error={errors.time} onChange={(time) => set({ time })} />
      </div>
      <Box label="Date" type="date" max={today} value={typed.day} error={errors.day} onChange={(day) => set({ day })} />
      {alert && (
        <p role="alert" className={errorText}>
          {alert}
        </p>
      )}
      <p role="status" className="text-sm font-semibold text-mint-ink empty:hidden">
        {added ? 'Added.' : ''}
      </p>
      <button type="submit" disabled={saving} className={`${primaryButton} w-full`}>
        {saving ? 'Saving' : 'Add an earlier time'}
      </button>
    </form>
  );
}

export function DeleteEarlierTime({ id, label }: { id: string; label: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        disabled={busy}
        aria-label={label}
        onClick={() =>
          start(async () => {
            const { errors } = await attempt(() => deleteEarlierTimeAction(id), FAILED);
            setFailed(errors ? Object.values(errors)[0] : null);
          })
        }
        className="-mr-2 grid size-11 place-items-center rounded-full text-muted hover:bg-danger-soft hover:text-danger"
      >
        <TrashIcon size={18} />
      </button>
      {failed && (
        <p role="alert" className={errorText}>
          {failed}
        </p>
      )}
    </div>
  );
}
