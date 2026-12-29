'use client';

import { useEffect, useRef, useState, type TransitionStartFunction } from 'react';
import { markWorkoutDoneAction } from '@/app/(app)/week/workout-actions';
import type { DoneWorkout } from '@/domain/planned-workouts';
import type { PlannedWorkoutView } from '@/server/planned-workouts';
import { formAlert } from '../entry-state';
import { useOfflineQueue } from '../offline-queue';
import { errorText, primaryButton, quietButton } from '../ui';
import { FigureFields } from './figure-fields';
import { estimateFor, readFigures, typedFigures } from './figures';

/**
 * Logs a planned workout on its own day, with its figures as they turned out. Without a connection it waits, so
 * wrong figures are refused here first. The save is the row's own transition, so nothing on the row closes the form
 * or opens another before there is an answer.
 */
export function MarkDoneForm({
  item,
  saving,
  start,
  onClose,
}: {
  item: PlannedWorkoutView;
  saving: boolean;
  start: TransitionStartFunction;
  onClose: () => void;
}) {
  const queue = useOfflineQueue();
  // Made once, so a second tap sends the same workout and not another one.
  const [workoutId] = useState(() => crypto.randomUUID());
  const [figures, setFigures] = useState(typedFigures(item));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formError = formAlert(errors, ['minutes', 'kcal']);

  // The button that opened it is gone. Not a field, which would bring the keyboard up over figures that are often right.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.focus(), []);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const read = readFigures(figures, item);
    if ('errors' in read) {
      setErrors(read.errors);
      return;
    }
    const { id: plannedId, day, name, activity } = item;
    const workout: DoneWorkout = { workoutId, plannedId, day, name, activity, ...read.figures };
    start(async () => {
      setErrors({});
      const result = await queue.sendOrQueue({ kind: 'workoutDone', workout }, () => markWorkoutDoneAction(workout));
      if (result?.error) setErrors({ form: result.error });
      else onClose();
    });
  };

  return (
    <form
      ref={form}
      tabIndex={-1}
      onSubmit={save}
      aria-label={`Mark ${item.name} done`}
      noValidate
      className="mb-3 flex flex-col gap-4 rounded-2xl p-4 ring-[1.5px] ring-line"
    >
      {formError && (
        <p role="alert" className={errorText}>
          {formError}
        </p>
      )}
      <FigureFields
        minutes={figures.minutes}
        kcal={figures.kcal}
        estimate={estimateFor(item.activity, item.weightKg, figures.minutes)}
        errors={errors}
        onChange={(change) => setFigures({ ...figures, ...change })}
      />
      <div className="flex flex-wrap gap-1">
        <button type="submit" disabled={saving} className={primaryButton}>
          {saving ? 'Saving' : 'Mark done'}
        </button>
        <button type="button" disabled={saving} onClick={onClose} className={quietButton}>
          Cancel
        </button>
      </div>
    </form>
  );
}
