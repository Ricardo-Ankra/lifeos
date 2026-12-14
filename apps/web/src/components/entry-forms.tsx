'use client';

import { useActionState, useState, type ReactNode } from 'react';
import { addFood, addWorkoutEntry, deleteFood, deleteWorkoutEntry, updateFood, updateWorkoutEntry } from '@/app/(app)/today/actions';
import { carryIntoNextWeek, saveWeighIn } from '@/app/(app)/progress/actions';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { initialEntryState, typedValue, type CarryState, type EntryState } from './entry-state';

type EntryAction = (previous: EntryState, form: FormData) => Promise<EntryState>;
type Initial = Record<string, string>;

const inputClass = 'rounded border border-neutral-400 bg-background px-3 py-2 text-base min-h-11';
const buttonClass = 'min-h-11 rounded bg-neutral-900 px-5 py-2 text-base text-white disabled:opacity-60';
const quietButtonClass = 'min-h-11 min-w-11 rounded border border-neutral-400 px-3 text-sm';

/** One form: submits to `action`, keeps what was typed on error, resets itself on success. */
function EntryForm({
  label,
  action,
  initial,
  submitLabel,
  onDone,
  extra,
  children,
}: {
  label: string;
  action: EntryAction;
  initial: Initial;
  submitLabel: string;
  onDone?: () => void;
  extra?: ReactNode;
  children: (field: (name: string, text: string, props?: Record<string, string | number>) => ReactNode) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(async (previous: EntryState, form: FormData) => {
    const next = await action(previous, form);
    if (next.saved > previous.saved) onDone?.();
    return next;
  }, initialEntryState);
  const values = state.values ?? initial;

  const field = (name: string, text: string, props: Record<string, string | number> = {}) => (
    <label key={name} className="flex flex-col gap-1 text-sm">
      {text}
      <input
        name={name}
        defaultValue={values[name] ?? ''}
        aria-invalid={state.errors[name] ? true : undefined}
        className={inputClass}
        {...props}
      />
      {state.errors[name] && (
        <span role="alert" className="text-red-700">
          {state.errors[name]}
        </span>
      )}
    </label>
  );

  return (
    <form
      action={formAction}
      aria-label={label}
      noValidate
      key={state.values ? JSON.stringify(state.values) : `saved-${state.saved}`}
      className="flex flex-col gap-3"
    >
      {extra}
      {state.errors.form && (
        <p role="alert" className="text-sm text-red-700">
          {state.errors.form}
        </p>
      )}
      {children(field)}
      <div>
        <button type="submit" disabled={pending} className={buttonClass}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

const numberProps = { type: 'number', inputMode: 'decimal', step: 'any' } as const;
const dayProps = { type: 'date' } as const;

export type FoodEntry = {
  id: string;
  name: string;
  kcal: number;
  enteredUnit: EnergyUnit;
  enteredValue: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  day: string;
};

export type WorkoutEntry = { id: string; name: string; kcal: number; minutes: number; day: string };

const energyLabel = (unit: EnergyUnit) => `Energy (${unit === 'kj' ? 'kJ' : 'kcal'})`;

function FoodFields({
  field,
  unit,
}: {
  field: (name: string, text: string, props?: Record<string, string | number>) => ReactNode;
  unit: EnergyUnit;
}) {
  return (
    <>
      {field('name', 'Name', { type: 'text', autoComplete: 'off' })}
      {field('value', energyLabel(unit), numberProps)}
      <div className="grid grid-cols-3 gap-2">
        {field('proteinG', 'Protein (g)', numberProps)}
        {field('carbsG', 'Carbs (g)', numberProps)}
        {field('fatG', 'Fat (g)', numberProps)}
      </div>
      {field('day', 'Day', dayProps)}
    </>
  );
}

export function AddFoodForm({ unit, defaultDay }: { unit: EnergyUnit; defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add food" action={addFood} initial={{ day: defaultDay }} submitLabel="Add food">
      {(field) => <FoodFields field={field} unit={unit} />}
    </EntryForm>
  );
}

const optionalText = (n: number | null) => (n === null ? '' : String(n));

export function FoodRow({ entry, unit }: { entry: FoodEntry; unit: EnergyUnit }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="rounded border border-neutral-300 p-3">
        <EntryForm
          label={`Edit ${entry.name}`}
          action={updateFood}
          submitLabel="Save"
          onDone={() => setEditing(false)}
          initial={{
            name: entry.name,
            value: typedValue(entry, unit),
            proteinG: optionalText(entry.proteinG),
            carbsG: optionalText(entry.carbsG),
            fatG: optionalText(entry.fatG),
            day: entry.day,
          }}
          extra={<input type="hidden" name="id" value={entry.id} />}
        >
          {(field) => <FoodFields field={field} unit={unit} />}
        </EntryForm>
        <button type="button" onClick={() => setEditing(false)} className={`${quietButtonClass} mt-2`}>
          Cancel
        </button>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-2 rounded border border-neutral-300 p-3">
      <div className="min-w-0">
        <p className="truncate font-medium">{entry.name}</p>
        <p className="text-sm text-neutral-600">{formatEnergy(entry.kcal, unit)}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button type="button" aria-label={`Edit ${entry.name}`} onClick={() => setEditing(true)} className={quietButtonClass}>
          Edit
        </button>
        <form action={deleteFood}>
          <input type="hidden" name="id" value={entry.id} />
          <button type="submit" aria-label={`Delete ${entry.name}`} className={quietButtonClass}>
            Delete
          </button>
        </form>
      </div>
    </li>
  );
}

function WorkoutFields({
  field,
}: {
  field: (name: string, text: string, props?: Record<string, string | number>) => ReactNode;
}) {
  return (
    <>
      {field('name', 'Name', { type: 'text', autoComplete: 'off' })}
      <div className="grid grid-cols-2 gap-2">
        {field('kcal', 'Energy burnt (kcal)', numberProps)}
        {field('minutes', 'Minutes', { type: 'number', inputMode: 'numeric', step: 1 })}
      </div>
      {field('day', 'Day', dayProps)}
    </>
  );
}

export function AddWorkoutForm({ defaultDay }: { defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add workout" action={addWorkoutEntry} initial={{ day: defaultDay }} submitLabel="Add workout">
      {(field) => <WorkoutFields field={field} />}
    </EntryForm>
  );
}

export function WorkoutRow({ entry, unit }: { entry: WorkoutEntry; unit: EnergyUnit }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="rounded border border-neutral-300 p-3">
        <EntryForm
          label={`Edit ${entry.name}`}
          action={updateWorkoutEntry}
          submitLabel="Save"
          onDone={() => setEditing(false)}
          initial={{ name: entry.name, kcal: String(entry.kcal), minutes: String(entry.minutes), day: entry.day }}
          extra={<input type="hidden" name="id" value={entry.id} />}
        >
          {(field) => <WorkoutFields field={field} />}
        </EntryForm>
        <button type="button" onClick={() => setEditing(false)} className={`${quietButtonClass} mt-2`}>
          Cancel
        </button>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-2 rounded border border-neutral-300 p-3">
      <div className="min-w-0">
        <p className="truncate font-medium">{entry.name}</p>
        <p className="text-sm text-neutral-600">
          {formatEnergy(entry.kcal, unit)}, {entry.minutes} min
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button type="button" aria-label={`Edit ${entry.name}`} onClick={() => setEditing(true)} className={quietButtonClass}>
          Edit
        </button>
        <form action={deleteWorkoutEntry}>
          <input type="hidden" name="id" value={entry.id} />
          <button type="submit" aria-label={`Delete ${entry.name}`} className={quietButtonClass}>
            Delete
          </button>
        </form>
      </div>
    </li>
  );
}

export function WeighInForm({ defaultDay }: { defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add weigh-in" action={saveWeighIn} initial={{ day: defaultDay }} submitLabel="Save weigh-in">
      {(field) => (
        <>
          {field('day', 'Day', dayProps)}
          {field('weightKg', 'Weight (kg)', numberProps)}
        </>
      )}
    </EntryForm>
  );
}

/**
 * Carries this week's unreachable shortfall into next week. `amount` is the figure on the
 * button; `weekStart` is the week it was drawn for, so a stale page cannot carry another week.
 */
export function CarryButton({ amount, weekStart }: { amount: string; weekStart: string }) {
  const [state, action, pending] = useActionState(carryIntoNextWeek, { message: null, error: null } as CarryState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="weekStart" value={weekStart} />
      <button type="submit" disabled={pending} className={buttonClass}>
        Carry {amount} into next week
      </button>
      {state.message && (
        <p role="status" className="text-sm text-green-800">
          {state.message}
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
