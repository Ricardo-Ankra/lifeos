'use client';

import { useState, useTransition } from 'react';
import { addPlannedWorkoutsAction } from '@/app/(app)/week/workout-actions';
import { ACTIVITIES, activityOf } from '@/domain/activities';
import type { Day } from '@/domain/dates';
import type { PlannedKind } from '@/domain/planned-workouts';
import type { PastSession } from '@/server/planned-workouts';
import { attempt, TRY_AGAIN } from '../attempt';
import { formAlert } from '../entry-state';
import { EffortChoice } from '../gym/effort-choice';
import { errorText, fieldLabel, input, primaryButton, quietButton } from '../ui';
import { useOnline } from '../use-online';
import { DayChips, FieldError } from '../week/plan-parts';
import { estimateFor, readFigures } from './figures';

// The select's values. A past session and an activity carry which one after the colon.
const PAST = 'past:';
const ACTIVITY = 'activity:';
const NEW_SESSION = 'new';
const OTHER = 'other';

/** What a choice fills the figures with: a past session's own, or nothing. */
function filledFrom(session: PastSession | undefined) {
  return {
    minutes: session ? String(session.minutes) : '',
    kcal: session && session.kcal !== null ? String(session.kcal) : '',
    hard: session?.hard ?? false,
  };
}

/** Plans one workout on any of the week's days still to come. What is typed is held here, so a refusal keeps it. */
export function AddPlannedForm({
  pastSessions,
  days,
  selectedDay,
  weightKg,
  onClose,
}: {
  pastSessions: PastSession[];
  /** Today and later only. */
  days: Day[];
  selectedDay: Day;
  weightKg: number;
  onClose: () => void;
}) {
  const online = useOnline();
  const [choice, setChoice] = useState(pastSessions[0] ? `${PAST}${pastSessions[0].name}` : NEW_SESSION);
  const [name, setName] = useState('');
  const [figures, setFigures] = useState(() => filledFrom(pastSessions[0]));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [adding, start] = useTransition();

  const past = pastSessions.find((s) => `${PAST}${s.name}` === choice);
  const activity = choice.startsWith(ACTIVITY) ? activityOf(choice.slice(ACTIVITY.length)) : null;
  const kind: PlannedKind = activity ? 'activity' : choice === OTHER ? 'other' : 'gym';
  const estimatedAs = activity?.key ?? (kind === 'gym' ? (figures.hard ? 'weights-hard' : 'weights') : null);
  const estimate = estimateFor(estimatedAs, weightKg, figures.minutes);
  const asksName = !past;
  const formError = formAlert(errors, ['minutes', 'kcal', 'days', ...(asksName ? ['name'] : [])]);
  const type = (change: Partial<typeof figures>) => setFigures({ ...figures, ...change });

  const choose = (value: string) => {
    const session = pastSessions.find((s) => `${PAST}${s.name}` === value);
    // A session's own figures do not carry over to something else.
    if (session || past) setFigures(filledFrom(session));
    setChoice(value);
    setErrors({});
  };

  const add = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ticked = new FormData(event.currentTarget).getAll('days').map(String);
    const read = readFigures(figures, { activity: estimatedAs, weightKg });
    if ('errors' in read) {
      setErrors(read.errors);
      return;
    }
    start(async () => {
      const result = await attempt(
        () =>
          addPlannedWorkoutsAction({
            kind,
            name: past ? past.name : name,
            ...(activity ? { activity: activity.key } : {}),
            ...(kind === 'gym' ? { hard: figures.hard } : {}),
            ...read.figures,
            days: ticked,
          }),
        { errors: { form: TRY_AGAIN } },
      );
      if ('errors' in result) setErrors(result.errors);
      else onClose();
    });
  };

  return (
    <form
      onSubmit={add}
      aria-label="Add a workout"
      noValidate
      className="mb-3 flex flex-col gap-4 rounded-2xl p-4 ring-[1.5px] ring-line"
    >
      {formError && (
        <p role="alert" className={errorText}>
          {formError}
        </p>
      )}
      <label className={fieldLabel}>
        Workout
        <select value={choice} onChange={(e) => choose(e.target.value)} className={input}>
          {pastSessions.length > 0 && (
            <optgroup label="Gym sessions">
              {pastSessions.map((s) => (
                <option key={s.name} value={`${PAST}${s.name}`}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          )}
          <option value={NEW_SESSION}>New gym session</option>
          <optgroup label="Activities">
            {ACTIVITIES.map((a) => (
              <option key={a.key} value={`${ACTIVITY}${a.key}`}>
                {a.label}
              </option>
            ))}
          </optgroup>
          <option value={OTHER}>Something else</option>
        </select>
      </label>
      {asksName && (
        <label className={fieldLabel}>
          {activity ? 'Name (optional)' : 'Name'}
          <input
            type="text"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={errors.name ? true : undefined}
            className={input}
          />
          <FieldError message={errors.name} />
        </label>
      )}
      <div className="grid grid-cols-2 items-start gap-2">
        <label className={fieldLabel}>
          Minutes
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={figures.minutes}
            onChange={(e) => type({ minutes: e.target.value })}
            aria-invalid={errors.minutes ? true : undefined}
            className={input}
          />
          <FieldError message={errors.minutes} />
        </label>
        <label className={fieldLabel}>
          Burnt (kcal)
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={figures.kcal}
            placeholder={estimate === null ? undefined : `about ${estimate}`}
            onChange={(e) => type({ kcal: e.target.value })}
            aria-invalid={errors.kcal ? true : undefined}
            className={input}
          />
          <FieldError message={errors.kcal} />
        </label>
      </div>
      {kind === 'gym' && <EffortChoice hard={figures.hard} onChange={(hard) => type({ hard })} />}
      <DayChips days={days} ticked={(day) => day === selectedDay} error={errors.days} />
      <div className="flex flex-wrap gap-1">
        <button type="submit" disabled={adding || !online} className={primaryButton}>
          {adding ? 'Adding' : 'Add'}
        </button>
        <button type="button" onClick={onClose} className={quietButton}>
          Cancel
        </button>
      </div>
    </form>
  );
}
