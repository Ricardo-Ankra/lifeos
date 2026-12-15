'use client';

import { useActionState, useState, type ReactNode } from 'react';
import { addFood, addWorkoutEntry, deleteFood, deleteWorkoutEntry, updateFood, updateWorkoutEntry } from '@/app/(app)/today/actions';
import { carryIntoNextWeek, saveWeighIn } from '@/app/(app)/progress/actions';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { initialEntryState, typedValue, type CarryState, type EntryState } from './entry-state';
import { ChevronIcon, CloseIcon, RunIcon, TrashIcon } from './icons';
import { darkButton, dangerButton, errorText, fieldLabel, input, primaryButton } from './ui';

type EntryAction = (previous: EntryState, form: FormData) => Promise<EntryState>;
type Initial = Record<string, string>;
type FieldFn = (name: string, text: string, props?: Record<string, string | number>) => ReactNode;
/** True when any of these fields has an error, or a typed value other than the day. */
type ShowsFn = (names: string[]) => boolean;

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
  children: (field: FieldFn, shows: ShowsFn) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(async (previous: EntryState, form: FormData) => {
    const next = await action(previous, form);
    if (next.saved > previous.saved) onDone?.();
    return next;
  }, initialEntryState);
  const values = state.values ?? initial;

  const field: FieldFn = (name, text, props = {}) => (
    <label key={name} className={fieldLabel}>
      {text}
      <input
        name={name}
        defaultValue={values[name] ?? ''}
        aria-invalid={state.errors[name] ? true : undefined}
        className={input}
        {...props}
      />
      {state.errors[name] && (
        <span role="alert" className={errorText}>
          {state.errors[name]}
        </span>
      )}
    </label>
  );

  const shows: ShowsFn = (names) =>
    names.some((n) => Boolean(state.errors[n]) || (n !== 'day' && (values[n] ?? '') !== ''));

  return (
    <form
      action={formAction}
      aria-label={label}
      noValidate
      key={state.values ? JSON.stringify(state.values) : `saved-${state.saved}`}
      className="flex flex-col gap-4"
    >
      {extra}
      {state.errors.form && (
        <p role="alert" className={errorText}>
          {state.errors.form}
        </p>
      )}
      {children(field, shows)}
      <button type="submit" disabled={pending} className={`${primaryButton} w-full`}>
        {pending ? 'Saving' : submitLabel}
      </button>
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
  loggedAt: string;
};

export type WorkoutEntry = { id: string; name: string; kcal: number; minutes: number; day: string; loggedAt: string };

const energyLabel = (unit: EnergyUnit) => `Energy (${unit === 'kj' ? 'kJ' : 'kcal'})`;

/** Fields most entries never need, folded away so the save button stays in reach. */
export function MoreDetail({ summary, open, children }: { summary: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group -mt-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-bold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronIcon size={16} className="transition-transform duration-200 group-open:rotate-90" />
        {summary}
      </summary>
      <div className="flex flex-col gap-4 pt-2">{children}</div>
    </details>
  );
}

function FoodFields({ field, shows, unit }: { field: FieldFn; shows: ShowsFn; unit: EnergyUnit }) {
  return (
    <>
      {field('name', 'Name', { type: 'text', autoComplete: 'off', enterKeyHint: 'next' })}
      {field('value', energyLabel(unit), { ...numberProps, enterKeyHint: 'done' })}
      <MoreDetail summary="Macros and day" open={shows(['proteinG', 'carbsG', 'fatG', 'day'])}>
        <div className="grid grid-cols-3 gap-2">
          {field('proteinG', 'Protein (g)', numberProps)}
          {field('carbsG', 'Carbs (g)', numberProps)}
          {field('fatG', 'Fat (g)', numberProps)}
        </div>
        {field('day', 'Day', dayProps)}
      </MoreDetail>
    </>
  );
}

export function AddFoodForm({ unit, defaultDay }: { unit: EnergyUnit; defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add food" action={addFood} initial={{ day: defaultDay }} submitLabel="Add food">
      {(field, shows) => <FoodFields field={field} shows={shows} unit={unit} />}
    </EntryForm>
  );
}

const optionalText = (n: number | null) => (n === null ? '' : String(n));

const clock = new Intl.DateTimeFormat('en-ZA', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Johannesburg',
});

/** The figure and unit apart, so the unit can sit smaller. */
function splitEnergy(kcal: number, unit: EnergyUnit): [string, string] {
  const text = formatEnergy(kcal, unit);
  const at = text.lastIndexOf(' ');
  return [text.slice(0, at), text.slice(at + 1)];
}

/** A resting entry: reads like a transaction, and the whole row opens it for editing. */
function EntryLine({
  name,
  detail,
  kcal,
  unit,
  burnt,
  onOpen,
}: {
  name: string;
  detail: string;
  kcal: number;
  unit: EnergyUnit;
  burnt: boolean;
  onOpen: () => void;
}) {
  const [figure, unitName] = splitEnergy(kcal, unit);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Edit ${name}, ${figure} ${unitName}${burnt ? ' burnt' : ''}`}
      className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 text-left transition-colors hover:bg-ground"
    >
      <span
        aria-hidden="true"
        className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold ${
          burnt ? 'bg-mint-soft text-mint-ink' : 'bg-sunken text-muted'
        }`}
      >
        {burnt ? <RunIcon size={20} /> : name.trim().charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.9375rem] leading-5 font-bold">{name}</span>
        <span className="block text-xs leading-4 font-semibold text-muted">{detail}</span>
      </span>
      <span className={`shrink-0 text-right text-[0.9375rem] font-bold ${burnt ? 'text-mint-ink' : ''}`}>
        {figure}
        <span className="ml-1 text-xs font-semibold text-muted">{burnt ? `${unitName} burnt` : unitName}</span>
      </span>
    </button>
  );
}

/** The editing state of a row: the same panel language as Add food, with Delete at its foot. */
function EditPanel({ children, onCancel, deleteAction, id, name }: {
  children: ReactNode;
  onCancel: () => void;
  deleteAction: (form: FormData) => Promise<void>;
  id: string;
  name: string;
}) {
  return (
    <div className="-mx-2 my-3 flex flex-col gap-3 rounded-2xl p-4 ring-[1.5px] ring-line">
      <div className="flex items-center justify-between gap-3">
        <h3 className="truncate text-base leading-6 font-bold">Edit {name}</h3>
        <button
          type="button"
          onClick={onCancel}
          aria-label={`Close edit ${name}`}
          className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"
        >
          <CloseIcon size={20} />
        </button>
      </div>
      {children}
      <form action={deleteAction} className="flex justify-center">
        <input type="hidden" name="id" value={id} />
        <button type="submit" aria-label={`Delete ${name}`} className={dangerButton}>
          <TrashIcon size={18} />
          Delete
        </button>
      </form>
    </div>
  );
}

export function FoodRow({ entry, unit }: { entry: FoodEntry; unit: EnergyUnit }) {
  const [editing, setEditing] = useState(false);
  const time = clock.format(new Date(entry.loggedAt));
  return (
    <li className="border-t border-line first:border-t-0">
      {editing ? (
        <EditPanel onCancel={() => setEditing(false)} deleteAction={deleteFood} id={entry.id} name={entry.name}>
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
            {(field, shows) => <FoodFields field={field} shows={shows} unit={unit} />}
          </EntryForm>
        </EditPanel>
      ) : (
        <EntryLine name={entry.name} detail={time} kcal={entry.kcal} unit={unit} burnt={false} onOpen={() => setEditing(true)} />
      )}
    </li>
  );
}

function WorkoutFields({ field, shows }: { field: FieldFn; shows: ShowsFn }) {
  return (
    <>
      {field('name', 'Name', { type: 'text', autoComplete: 'off', enterKeyHint: 'next' })}
      <div className="grid grid-cols-2 gap-2">
        {field('kcal', 'Energy burnt (kcal)', numberProps)}
        {field('minutes', 'Minutes', { type: 'number', inputMode: 'numeric', step: 1, enterKeyHint: 'done' })}
      </div>
      <MoreDetail summary="Another day" open={shows(['day'])}>
        {field('day', 'Day', dayProps)}
      </MoreDetail>
    </>
  );
}

export function AddWorkoutForm({ defaultDay }: { defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add workout" action={addWorkoutEntry} initial={{ day: defaultDay }} submitLabel="Add workout">
      {(field, shows) => <WorkoutFields field={field} shows={shows} />}
    </EntryForm>
  );
}

export function WorkoutRow({ entry, unit }: { entry: WorkoutEntry; unit: EnergyUnit }) {
  const [editing, setEditing] = useState(false);
  const time = clock.format(new Date(entry.loggedAt));
  return (
    <li className="border-t border-line first:border-t-0">
      {editing ? (
        <EditPanel onCancel={() => setEditing(false)} deleteAction={deleteWorkoutEntry} id={entry.id} name={entry.name}>
          <EntryForm
            label={`Edit ${entry.name}`}
            action={updateWorkoutEntry}
            submitLabel="Save"
            onDone={() => setEditing(false)}
            initial={{ name: entry.name, kcal: String(entry.kcal), minutes: String(entry.minutes), day: entry.day }}
            extra={<input type="hidden" name="id" value={entry.id} />}
          >
            {(field, shows) => <WorkoutFields field={field} shows={shows} />}
          </EntryForm>
        </EditPanel>
      ) : (
        <EntryLine
          name={entry.name}
          detail={`${time} · ${entry.minutes} min`}
          kcal={entry.kcal}
          unit={unit}
          burnt
          onOpen={() => setEditing(true)}
        />
      )}
    </li>
  );
}

export function WeighInForm({ defaultDay }: { defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add weigh-in" action={saveWeighIn} initial={{ day: defaultDay }} submitLabel="Save weigh-in">
      {(field) => (
        <div className="grid grid-cols-2 gap-2">
          {field('weightKg', 'Weight (kg)', numberProps)}
          {field('day', 'Day', dayProps)}
        </div>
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
      <button type="submit" disabled={pending} className={`${darkButton} w-full`}>
        Carry {amount} into next week
      </button>
      {state.message && (
        <p role="status" className="text-sm font-semibold text-mint-ink">
          {state.message}
        </p>
      )}
      {state.error && (
        <p role="alert" className={errorText}>
          {state.error}
        </p>
      )}
    </form>
  );
}
