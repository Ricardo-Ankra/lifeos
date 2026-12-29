'use client';

import { useState, useTransition } from 'react';
import { changePlannedWorkoutAction } from '@/app/(app)/week/workout-actions';
import type { Day } from '@/domain/dates';
import { lastPlanDay } from '@/domain/planned-workouts';
import type { PlannedWorkoutView } from '@/server/planned-workouts';
import { attempt, TRY_AGAIN } from '../attempt';
import { formAlert } from '../entry-state';
import { errorText, fieldLabel, input, primaryButton, quietButton } from '../ui';
import { useOnline } from '../use-online';
import { FieldError } from '../week/plan-parts';
import { FigureFields } from './figure-fields';
import { estimateFor, readFigures } from './figures';

/** Moves a planned workout or changes its figures. A blank burn is estimated again, so only a typed one is filled in. */
export function ChangePlannedForm({
  item,
  today,
  onClose,
}: {
  item: PlannedWorkoutView;
  today: Day;
  onClose: () => void;
}) {
  const online = useOnline();
  const [day, setDay] = useState(item.day);
  const [figures, setFigures] = useState({
    minutes: String(item.minutes),
    kcal: item.isEstimate || item.kcal === null ? '' : String(item.kcal),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, start] = useTransition();
  const estimate = estimateFor(item.activity, item.weightKg, figures.minutes);
  const formError = formAlert(errors, ['day', 'minutes', 'kcal']);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const read = readFigures(figures, { activity: item.activity, weightKg: item.weightKg });
    if ('errors' in read) {
      setErrors(read.errors);
      return;
    }
    start(async () => {
      const result = await attempt(() => changePlannedWorkoutAction(item.id, { day, ...read.figures }), {
        errors: { form: TRY_AGAIN },
      });
      if ('errors' in result) setErrors(result.errors);
      else onClose();
    });
  };

  return (
    <form
      onSubmit={save}
      aria-label={`Change ${item.name}`}
      noValidate
      className="mb-3 flex flex-col gap-4 rounded-2xl p-4 ring-[1.5px] ring-line"
    >
      {formError && (
        <p role="alert" className={errorText}>
          {formError}
        </p>
      )}
      <label className={fieldLabel}>
        Day
        <input
          type="date"
          value={day}
          min={today}
          max={lastPlanDay(today)}
          onChange={(e) => setDay(e.target.value)}
          aria-invalid={errors.day ? true : undefined}
          className={input}
        />
        <FieldError message={errors.day} />
      </label>
      <FigureFields
        minutes={figures.minutes}
        kcal={figures.kcal}
        estimate={estimate}
        errors={errors}
        onChange={(change) => setFigures({ ...figures, ...change })}
      />
      <div className="flex flex-wrap gap-1">
        <button type="submit" disabled={saving || !online} className={primaryButton}>
          {saving ? 'Saving' : 'Save'}
        </button>
        <button type="button" onClick={onClose} className={quietButton}>
          Cancel
        </button>
      </div>
    </form>
  );
}
