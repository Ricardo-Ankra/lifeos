'use client';

import { useActionState, useState } from 'react';
import { initialEntryState, type EntryState } from '@/components/entry-state';
import type { EaterView } from '@/server/eaters';
import {
  dangerButton,
  errorText,
  fieldLabel,
  input,
  noteText,
  panel,
  primaryButton,
  quietButton,
  sectionTitle,
} from '@/components/ui';
import { addEaterAction, deleteEaterAction, updateEaterAction } from './household-actions';

type Impact = { planItems: number; removed: number };
type EaterAction = (previous: EntryState, form: FormData) => Promise<EntryState>;

const portionText = (factor: number) => `${factor.toFixed(1)} portion`;

function removeCopy(name: string, impact: Impact | undefined): string {
  if (!impact || impact.planItems === 0) return `Remove ${name}?`;
  const meals = impact.planItems === 1 ? '1 planned meal' : `${impact.planItems} planned meals`;
  let tail = '';
  if (impact.removed === 1) tail = impact.planItems === 1 ? ' It has no one else and goes too.' : ' 1 of them has no one else and goes too.';
  else if (impact.removed > 1) tail = ` ${impact.removed} of them have no one else and go too.`;
  return `${name} is in ${meals}.${tail}`;
}

/** Name and Portion fields in a form that saves through `action` and calls `onDone` after a save. */
function EaterForm({
  action,
  id,
  name,
  factor,
  showName,
  submitLabel,
  onDone,
  children,
}: {
  action: EaterAction;
  id?: string;
  name: string;
  factor: string;
  showName: boolean;
  submitLabel: string;
  onDone: () => void;
  children?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(async (previous: EntryState, form: FormData) => {
    const next = await action(previous, form);
    if (next.saved > previous.saved) onDone();
    return next;
  }, initialEntryState);
  const values = state.values ?? { name, factor };
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      {id && <input type="hidden" name="id" value={id} />}
      {showName && (
        <label className={fieldLabel}>
          Name
          <input
            name="name"
            defaultValue={values.name}
            maxLength={40}
            aria-invalid={state.errors.name ? true : undefined}
            className={input}
          />
          {state.errors.name && (
            <span role="alert" className={errorText}>
              {state.errors.name}
            </span>
          )}
        </label>
      )}
      <label className={fieldLabel}>
        Portion
        <input
          name="factor"
          type="number"
          step="0.1"
          min="0.1"
          max="3"
          inputMode="decimal"
          defaultValue={values.factor}
          aria-invalid={state.errors.factor ? true : undefined}
          className={input}
        />
        {state.errors.factor && (
          <span role="alert" className={errorText}>
            {state.errors.factor}
          </span>
        )}
      </label>
      {state.errors.form && (
        <span role="alert" className={errorText}>
          {state.errors.form}
        </span>
      )}
      <div className="flex flex-wrap gap-1">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? 'Saving' : submitLabel}
        </button>
        {children}
      </div>
    </form>
  );
}

function EaterRow({ eater, impact }: { eater: EaterView; impact: Impact | undefined }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const close = () => {
    setEditing(false);
    setConfirming(false);
  };

  if (!editing) {
    return (
      <li className="flex items-center justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-base font-semibold text-ink">{eater.name}</span>
          <span className={noteText}>{portionText(eater.factor)}</span>
        </div>
        <button type="button" aria-label={`Edit ${eater.name}`} onClick={() => setEditing(true)} className={quietButton}>
          Edit
        </button>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-sunken p-3">
      <EaterForm
        action={updateEaterAction}
        id={eater.id}
        name={eater.name}
        factor={eater.factor.toFixed(1)}
        showName={!eater.isOwner}
        submitLabel="Save"
        onDone={close}
      >
        <button type="button" onClick={close} className={quietButton}>
          Cancel
        </button>
        {!eater.isOwner && !confirming && (
          <button type="button" onClick={() => setConfirming(true)} className={dangerButton}>
            Delete
          </button>
        )}
      </EaterForm>
      {confirming && (
        <form action={deleteEaterAction} className="flex flex-col gap-1 rounded-2xl bg-danger-soft p-3">
          <input type="hidden" name="id" value={eater.id} />
          <p className={noteText}>{removeCopy(eater.name, impact)}</p>
          <div className="flex gap-1">
            <button type="submit" className={dangerButton}>
              Remove for good
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={quietButton}>
              Keep them
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

export function Household({ eaters, impacts }: { eaters: EaterView[]; impacts: Record<string, Impact> }) {
  const [adding, setAdding] = useState(false);
  return (
    <section aria-labelledby="household-title" className={`${panel} mb-6 flex flex-col gap-4 p-5`}>
      <h2 id="household-title" className={sectionTitle}>
        Household
      </h2>
      <ul className="flex flex-col gap-3">
        {eaters.map((e) => (
          <EaterRow key={`${e.id}:${e.name}:${e.factor}`} eater={e} impact={impacts[e.id]} />
        ))}
      </ul>
      {adding ? (
        <EaterForm
          action={addEaterAction}
          name=""
          factor="1.0"
          showName
          submitLabel="Add"
          onDone={() => setAdding(false)}
        >
          <button type="button" onClick={() => setAdding(false)} className={quietButton}>
            Cancel
          </button>
        </EaterForm>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className={quietButton}>
          Add someone
        </button>
      )}
      <p className={noteText}>
        A portion of 1.0 is one portion of a meal. Shopping amounts and the Week tab use these.
      </p>
    </section>
  );
}
