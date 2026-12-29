'use client';

import { useActionState, useRef, useState, useTransition } from 'react';
import { removeWeeklyNumber, saveWeeklyNumber } from '@/app/(app)/progress/actions';
import { attempt, TRY_AGAIN } from './attempt';
import { initialEntryState, type EntryState } from './entry-state';
import {
  dangerButton,
  errorText,
  fieldLabel,
  input,
  noteText,
  panel,
  quietButton,
  secondaryButton,
  sectionTitle,
} from './ui';
import { useOnline } from './use-online';
import { OfflineNote } from './week/plan-parts';

/** Sets the weekly number, or removes the one in force. */
function NumberForm({ perWeek, onDone }: { perWeek: number | null; onDone: () => void }) {
  const online = useOnline();
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, start] = useTransition();
  const [state, action, pending] = useActionState(async (previous: EntryState, form: FormData) => {
    setRemoveError(null);
    const next = await attempt(() => saveWeeklyNumber(previous, form), {
      errors: { form: TRY_AGAIN },
      values: { perWeek: String(form.get('perWeek') ?? '') },
      saved: previous.saved,
    });
    if (next.saved > previous.saved) onDone();
    return next;
  }, initialEntryState);
  const off = pending || removing || !online;
  const kept = state.values?.perWeek;
  // Only what the last button pressed led to: Remove clears what an earlier Save was refused for.
  const errors: EntryState['errors'] = removing ? {} : removeError ? { form: removeError } : state.errors;
  const { form: formError, perWeek: fieldError } = errors;

  const remove = () =>
    start(async () => {
      setRemoveError(null);
      const { error } = await attempt(removeWeeklyNumber, { error: TRY_AGAIN });
      if (error) setRemoveError(error);
      else onDone();
    });

  return (
    <form action={action} noValidate aria-label="Weekly number" className="flex flex-col gap-3 pt-3">
      <OfflineNote />
      {formError && (
        <p role="alert" className={errorText}>
          {formError}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label className={fieldLabel}>
          Workouts a week
          <input
            key={kept ?? 'new'}
            name="perWeek"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            defaultValue={kept ?? perWeek ?? ''}
            aria-invalid={fieldError ? true : undefined}
            className={input}
          />
        </label>
        {fieldError && (
          <span role="alert" className={errorText}>
            {fieldError}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button type="submit" disabled={off} className={secondaryButton}>
          {pending ? 'Saving' : 'Save'}
        </button>
        {perWeek !== null && (
          <button type="button" disabled={off} onClick={remove} className={dangerButton}>
            Remove the number
          </button>
        )}
      </div>
    </form>
  );
}

/** This week's workouts against the weekly number, the run, and the form that changes the number. */
export function ConsistencyPanel({ count, run, perWeek }: { count: string; run: string | null; perWeek: number | null }) {
  const [open, setOpen] = useState(false);
  const section = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // What had the focus goes with the form. The answer can be slow, so whoever moved on to another field keeps it.
  const done = () => {
    const at = document.activeElement;
    if (!at || at === document.body || section.current?.contains(at)) opener.current?.focus();
    setOpen(false);
  };
  return (
    <section ref={section} aria-labelledby="consistency-title" className={`${panel} px-5 pt-2 pb-4`}>
      <div className="flex min-h-12 items-center justify-between gap-3">
        <h2 id="consistency-title" className={sectionTitle}>
          Consistency
        </h2>
        <button
          ref={opener}
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`${quietButton} -mr-4`}
        >
          {open ? 'Cancel' : perWeek === null ? 'Set a weekly number' : 'Change'}
        </button>
      </div>
      <p className="text-[0.9375rem] font-bold">{count}</p>
      {run !== null && <p className={noteText}>{run}</p>}
      {open && <NumberForm perWeek={perWeek} onDone={done} />}
    </section>
  );
}
