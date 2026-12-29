'use client';

import { useId, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { saveTimedAction, type TimedSaved } from '@/app/(app)/timed/actions';
import { STATION_INFO, STATIONS, TIMED_KINDS, type TimedKind } from '@/domain/timed';
import { paceText, readTime } from '@/domain/timed-text';
import { typedNumber } from '@/domain/typed-number';
import { attempt, TRY_AGAIN } from '../attempt';
import { CloseIcon, PlusIcon } from '../icons';
import { MoreDetail } from '../more-detail';
import { errorText, fieldLabel, input, noteText, panel, primaryButton, secondaryButton } from '../ui';
import { useOnline } from '../use-online';
import { Box, DivisionChoice, TimeBox } from './fields';
import {
  addRow,
  chooseEvent,
  measureOf,
  partsOf,
  readForm,
  SIM_SLOTS,
  stillWrong,
  weighs,
  type Errors,
  type LastStations,
  type Row,
  type RowEvent,
  type TimedForm,
} from './form-state';

const KIND_LABELS: Record<TimedKind, string> = { run: 'Run', hyrox: 'Hyrox session', sim: 'Full sim' };

function KindChoice({ kind, onChange }: { kind: TimedKind; onChange: (kind: TimedKind) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="sr-only">What you did</legend>
      <div className="grid grid-cols-[2fr_3fr_2fr] gap-1 rounded-full bg-sunken p-1">
        {TIMED_KINDS.map((option) => (
          <label
            key={option}
            className="relative flex min-h-11 cursor-pointer items-center justify-center rounded-full text-sm font-bold whitespace-nowrap text-muted has-checked:bg-panel has-checked:text-ink has-checked:shadow-[0_1px_3px_rgba(11,27,43,0.12)] has-focus-visible:outline-2 has-focus-visible:outline-ink"
          >
            <input type="radio" name={name} checked={kind === option} onChange={() => onChange(option)} className="sr-only" />
            {KIND_LABELS[option]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Opens when one of its boxes is filled or wrong, and then stays so: emptying a box must not fold it away. */
function Folded({ summary, filled, children }: { summary: string; filled: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(filled);
  if (filled && !opened) setOpened(true);
  return (
    <MoreDetail summary={summary} open={opened}>
      {children}
    </MoreDetail>
  );
}

function RowFields({ row, place, last, errors, onChange, onRemove }: {
  row: Row;
  place: number;
  last: LastStations;
  errors: Errors;
  onChange: (row: Row) => void;
  onRemove: () => void;
}) {
  const { event } = row;
  const error = (box: string) => errors[`row-${row.id}-${box}`];
  const info = event === 'run' ? null : STATION_INFO[event];
  const race = info?.weights ? [...new Set(Object.values(info.weights))].sort((a, b) => a - b) : null;
  return (
    <li>
      <fieldset className="flex flex-col gap-3 border-t border-line pt-4">
        <legend className="sr-only">{`Time ${place}`}</legend>
        <div className="flex items-end gap-2">
          <label className={`${fieldLabel} min-w-0 flex-1`}>
            Station
            <select value={event} onChange={(e) => onChange(chooseEvent(row, e.target.value as RowEvent, last))} className={input}>
              {STATIONS.map((s) => (
                <option key={s} value={s}>
                  {STATION_INFO[s].label}
                </option>
              ))}
              <option value="run">Run</option>
            </select>
          </label>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove time ${place}`}
            className="-mr-2 mb-0.5 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"
          >
            <CloseIcon size={20} />
          </button>
        </div>
        <div className={`grid items-start gap-2 ${weighs(event) ? 'grid-cols-3' : 'grid-cols-2'}`}>
          <Box
            label={measureOf(event) === 'metres' ? 'Metres' : 'Reps'}
            inputMode="numeric"
            value={row.amount}
            error={error('amount')}
            onChange={(amount) => onChange({ ...row, amount })}
          />
          {weighs(event) && (
            <Box
              label={info?.perHand ? 'Kg a hand' : 'Kg'}
              inputMode="decimal"
              value={row.weight}
              error={error('weight')}
              onChange={(weight) => onChange({ ...row, weight })}
            />
          )}
          <TimeBox label="Time" value={row.time} error={error('time')} onChange={(time) => onChange({ ...row, time })} />
        </div>
        {race && (
          <p className={noteText}>
            {`Race weights: ${race.join(', ')} kg${info?.perHand ? ' a hand' : event.startsWith('sled') ? ', sled included' : ''}.`}
          </p>
        )}
      </fieldset>
    </li>
  );
}

/** Logs a run, a Hyrox session or a sim, or with `editing` changes one. The page holds the form, so it can keep a draft. */
export function TimedFormPanel({
  id,
  form,
  onChange,
  today,
  last,
  plannedId,
  editing = false,
  onSaved,
}: {
  id: string;
  form: TimedForm;
  onChange: (form: TimedForm) => void;
  today: string;
  last: LastStations;
  plannedId?: string;
  editing?: boolean;
  onSaved: (id: string) => void;
}) {
  const online = useOnline();
  const [errors, setErrors] = useState<Errors>({});
  const [saving, start] = useTransition();
  const set = (change: Partial<TimedForm>) => {
    const changed = { ...form, ...change };
    setErrors((shown) => (Object.keys(shown).length > 0 ? stillWrong(shown, changed) : shown));
    onChange(changed);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const read = readForm(form, { id, plannedId });
    if ('errors' in read) {
      setErrors(read.errors);
      return;
    }
    start(async () => {
      const result = await attempt<TimedSaved>(() => saveTimedAction(read.input, editing), { errors: { form: TRY_AGAIN } });
      if ('errors' in result) setErrors(result.errors);
      else {
        setErrors({});
        onSaved(result.id);
      }
    });
  };

  const metres = typedNumber(form.distance) * 1000;
  const runSeconds = readTime(form.time);
  const parts = partsOf(form.distance);
  const setRows = (rows: Row[]) => set({ rows });
  // What the server refuses about the times together has no box of its own, nor have a run's or a sim's minutes.
  const alert = errors.form ?? errors.results ?? errors.id ?? (form.kind === 'hyrox' ? undefined : errors.minutes);
  const wrong = Object.keys(errors).length > 0;

  return (
    <form onSubmit={submit} noValidate aria-label={editing ? 'Change workout' : 'Log a run or Hyrox'} className="flex flex-col gap-5">
      {/* What is typed while it is being saved would not be in what was sent. */}
      <fieldset disabled={saving} className="contents">
        <KindChoice
          kind={form.kind}
          onChange={(kind) => {
            set({ kind, rows: kind === 'hyrox' && form.rows.length === 0 ? addRow([], last) : form.rows });
            setErrors({});
          }}
        />

        <div className={`${panel} flex flex-col gap-4 p-5`}>
          {form.kind === 'run' && (
            <>
              <div className="grid grid-cols-2 items-start gap-2">
                <Box label="Distance (km)" inputMode="decimal" value={form.distance} error={errors.distance} onChange={(distance) => set({ distance })} />
                <TimeBox label="Time" value={form.time} error={errors.time} onChange={(time) => set({ time })} />
              </div>
              <p aria-live="polite" className={`${noteText} empty:hidden`}>
                {metres >= 100 && runSeconds ? `Pace: ${paceText(metres, runSeconds)}` : ''}
              </p>
              {parts.length > 0 && (
                <Folded
                  summary="Fastest parts of this run"
                  filled={parts.some((p) => Boolean(errors[`fastest-${p.metres}`] || form.fastest[p.metres]))}
                >
                  <p className={noteText}>From Strava, if you want them to count for your bests.</p>
                  <div className="grid grid-cols-2 items-start gap-2">
                    {parts.map(({ metres: length, label }) => (
                      <TimeBox
                        key={length}
                        label={`Fastest ${label.toLowerCase()}`}
                        value={form.fastest[length] ?? ''}
                        error={errors[`fastest-${length}`]}
                        onChange={(time) => set({ fastest: { ...form.fastest, [length]: time } })}
                      />
                    ))}
                  </div>
                </Folded>
              )}
            </>
          )}

          {form.kind === 'hyrox' && (
            <>
              <Box label="Whole session, rests included (minutes)" inputMode="numeric" value={form.minutes} error={errors.minutes} onChange={(minutes) => set({ minutes })} />
              {form.rows.length > 0 && (
                <ul aria-label="Times" className="flex flex-col gap-5">
                  {form.rows.map((row, i) => (
                    <RowFields
                      key={row.id}
                      row={row}
                      place={i + 1}
                      last={last}
                      errors={errors}
                      onChange={(changed) => setRows(form.rows.map((r) => (r.id === row.id ? changed : r)))}
                      onRemove={() => setRows(form.rows.filter((r) => r.id !== row.id))}
                    />
                  ))}
                </ul>
              )}
              {errors.rows && (
                <p role="alert" className={errorText}>
                  {errors.rows}
                </p>
              )}
              <button type="button" onClick={() => setRows(addRow(form.rows, last))} className={`${secondaryButton} w-full`}>
                <PlusIcon size={18} />
                Add another time
              </button>
            </>
          )}

          {form.kind === 'sim' && (
            <>
              <div className="grid grid-cols-2 items-start gap-2">
                <DivisionChoice value={form.division} error={errors.division} onChange={(division) => set({ division })} />
                <TimeBox label="Whole time" value={form.time} error={errors.time} onChange={(time) => set({ time })} />
              </div>
              <Folded summary="Splits" filled={SIM_SLOTS.some((s) => Boolean(errors[`split-${s.position}`] || form.splits[s.position]))}>
                <p className={noteText}>
                  Fill in the ones you have. They count for your bests at the race distances and your division&apos;s weights.
                </p>
                <div className="grid grid-cols-2 items-start gap-2">
                  {SIM_SLOTS.map(({ position, label }) => (
                    <TimeBox
                      key={position}
                      label={label}
                      value={form.splits[position] ?? ''}
                      error={errors[`split-${position}`]}
                      onChange={(time) => set({ splits: { ...form.splits, [position]: time } })}
                    />
                  ))}
                </div>
              </Folded>
            </>
          )}
        </div>

        <div className={`${panel} flex flex-col gap-4 p-5`}>
          <div className="grid grid-cols-2 items-start gap-2">
            <Box label="Burnt (kcal)" inputMode="decimal" placeholder="Estimate" value={form.kcal} error={errors.kcal} onChange={(kcal) => set({ kcal })} />
            <Box label="Name (optional)" maxLength={200} value={form.name} error={errors.name} onChange={(name) => set({ name })} />
          </div>
          <Box label="Day" type="date" max={today} value={form.day} error={errors.day} onChange={(day) => set({ day })} />
          <p className={noteText}>Leave the burn blank and it is estimated from the {form.kind === 'run' ? 'pace and time' : 'time'}.</p>
        </div>
      </fieldset>

      {(alert || wrong) && (
        <p role="alert" className={errorText}>
          {alert ?? 'Something above needs another look.'}
        </p>
      )}
      {!online && (
        <p role="status" className={noteText}>
          You&apos;re offline.{editing ? ' Save once you have a connection.' : ' What you typed is kept on this phone until you save it.'}
        </p>
      )}
      <button type="submit" disabled={saving || !online} className={`${primaryButton} w-full`}>
        {saving ? 'Saving' : 'Save'}
      </button>
    </form>
  );
}
