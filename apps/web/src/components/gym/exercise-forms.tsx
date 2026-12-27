'use client';

import { useActionState, useId } from 'react';
import {
  addEarlierBestAction,
  deleteEarlierBestAction,
  openExerciseAction,
  renameExerciseAction,
  type FormError,
} from '@/app/(app)/progress/exercises/actions';
import type { ExerciseKind } from '@/domain/strength';
import { EntryForm } from '../entry-forms';
import { ChevronIcon, TrashIcon } from '../icons';
import { MoreDetail } from '../more-detail';
import { errorText, fieldLabel, input, noteText, panel, secondaryButton } from '../ui';
import { KIND_HINTS, KIND_NAMES } from './exercise-picker';

const NONE: FormError = { error: null };

function Alert({ error }: { error: string | null }) {
  return (
    error && (
      <p role="alert" className={errorText}>
        {error}
      </p>
    )
  );
}

/** The starter exercises not used yet. A form, not links: opening one makes it. */
export function StarterList({ names }: { names: string[] }) {
  const [state, action, pending] = useActionState(openExerciseAction, NONE);
  return (
    <form action={action} className={`${panel} px-5 py-1`}>
      <Alert error={state.error} />
      <ul aria-label="Starter exercises">
        {names.map((name) => (
          <li key={name} className="border-t border-line first:border-t-0">
            <button
              type="submit"
              name="starter"
              value={name}
              disabled={pending}
              className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 text-left text-[0.9375rem] leading-5 font-bold hover:bg-ground"
            >
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
              <ChevronIcon size={16} className="shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </form>
  );
}

/** Adds a name that is not there, asking which kind it is. */
export function NewExercise({ name }: { name: string }) {
  const id = useId();
  const [state, action, pending] = useActionState(openExerciseAction, NONE);
  return (
    <form action={action} aria-labelledby={`${id}-new`} className={`${panel} flex flex-col gap-2 p-5`}>
      <input type="hidden" name="name" value={name} />
      <p id={`${id}-new`} className="text-[0.9375rem] font-bold [overflow-wrap:anywhere]">
        Add “{name}”
      </p>
      <Alert error={state.error} />
      {(['weighted', 'bodyweight'] as const).map((kind) => (
        <button
          key={kind}
          type="submit"
          name="kind"
          value={kind}
          disabled={pending}
          aria-label={KIND_NAMES[kind]}
          aria-describedby={`${id}-${kind}`}
          className="flex min-h-12 flex-col justify-center rounded-2xl bg-ground px-4 py-3 text-left hover:bg-sunken"
        >
          <span className="text-[0.9375rem] font-bold">{KIND_NAMES[kind]}</span>
          <span id={`${id}-${kind}`} className={noteText}>
            {KIND_HINTS[kind]}
          </span>
        </button>
      ))}
    </form>
  );
}

export function EarlierBestForm({ id, kind, today }: { id: string; kind: ExerciseKind; today: string }) {
  const figure = { type: 'text', autoComplete: 'off' } as const;
  return (
    <EntryForm
      label="Add an earlier best"
      action={addEarlierBestAction}
      initial={{}}
      submitLabel="Add an earlier best"
      extra={
        <>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="kind" value={kind} />
          <p className={noteText}>A best from before you used LifeOS. {KIND_HINTS[kind]}</p>
        </>
      }
    >
      {(field) => (
        <>
          <div className="grid grid-cols-2 items-start gap-2">
            {field('weightKg', kind === 'bodyweight' ? 'Added weight (kg)' : 'Weight (kg)', {
              ...figure,
              inputMode: 'decimal',
            })}
            {field('reps', 'Reps', { ...figure, inputMode: 'numeric' })}
          </div>
          {field('day', 'Date', { type: 'date', max: today })}
        </>
      )}
    </EntryForm>
  );
}

export function DeleteEarlierBest({ id, label }: { id: string; label: string }) {
  const [state, action, pending] = useActionState(deleteEarlierBestAction, NONE);
  return (
    <form action={action} className="flex flex-col items-end">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        aria-label={label}
        className="-mr-2 grid size-11 place-items-center rounded-full text-muted hover:bg-danger-soft hover:text-danger"
      >
        <TrashIcon size={18} />
      </button>
      <Alert error={state.error} />
    </form>
  );
}

/** The name, and the kind while the exercise has no sets. */
export function RenameExercise({
  id,
  name,
  kind,
  kindFixed,
}: {
  id: string;
  name: string;
  kind: ExerciseKind;
  kindFixed: boolean;
}) {
  const kindError = useId();
  return (
    <MoreDetail summary={kindFixed ? 'Rename' : 'Rename or change kind'} open={false}>
      <EntryForm
        label="Rename"
        action={renameExerciseAction}
        initial={{ name, kind }}
        submitLabel="Save"
        // The earlier best's button is the screen's mint one.
        submitClass={secondaryButton}
        extra={
          <>
            <input type="hidden" name="id" value={id} />
            {kindFixed && <input type="hidden" name="kind" value={kind} />}
          </>
        }
      >
        {(field, _shows, values, errors) => (
          <>
            {field('name', 'Name', { type: 'text', autoComplete: 'off', maxLength: 100 })}
            {!kindFixed && (
              <label className={fieldLabel}>
                Kind
                <select
                  name="kind"
                  defaultValue={values.kind}
                  aria-label="Kind"
                  aria-invalid={errors.kind ? true : undefined}
                  aria-describedby={errors.kind ? kindError : undefined}
                  className={input}
                >
                  <option value="weighted">{KIND_NAMES.weighted}</option>
                  <option value="bodyweight">{KIND_NAMES.bodyweight}</option>
                </select>
                {/* A set can arrive from elsewhere while the choice is still on screen. */}
                {errors.kind && (
                  <span id={kindError} role="alert" className={errorText}>
                    {errors.kind}
                  </span>
                )}
              </label>
            )}
          </>
        )}
      </EntryForm>
    </MoreDetail>
  );
}
