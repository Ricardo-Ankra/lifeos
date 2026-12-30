'use client';

import Link from 'next/link';
import { useActionState, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { addFood, addWorkoutEntry, deleteFood, deleteWorkoutEntry, updateFood, updateWorkoutEntry } from '@/app/(app)/today/actions';
import { carryIntoNextWeek, saveWeighIn, setCarry } from '@/app/(app)/progress/actions';
import { ACTIVITIES } from '@/domain/activities';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { initialEntryState, typedValue, type CarryState, type EntryState, type LoggedEntry } from './entry-state';
import type { EntryLine as FoodLine } from '@/server/food-log';
import { FoodLinesForm } from './food-lines-form';
import { CloseIcon, RunIcon, TrashIcon } from './icons';
import { MoreDetail } from './more-detail';
import { useOfflineQueue } from './offline-queue';
import { darkButton, dangerButton, errorText, fieldLabel, input, noteText, primaryButton, secondaryPair } from './ui';

type EntryAction = (previous: EntryState, form: FormData) => Promise<EntryState>;
export type Initial = Record<string, string>;
export type FieldFn = (name: string, text: string, props?: Record<string, string | number>) => ReactNode;
/** True when any of these fields has an error, or a typed value other than the day. */
type ShowsFn = (names: string[]) => boolean;

/** One form: submits to `action`, keeps what was typed on error, resets itself on success. */
export function EntryForm({
  label,
  action,
  initial,
  submitLabel,
  onDone,
  extra,
  submitClass = primaryButton,
  children,
}: {
  label: string;
  action: EntryAction;
  initial: Initial;
  submitLabel: string;
  onDone?: (state: EntryState) => void;
  extra?: ReactNode;
  /** For a second form on a screen that already has its main button. */
  submitClass?: string;
  /** `errors` is for a control not made with `field`, which has to show its own. */
  children: (field: FieldFn, shows: ShowsFn, values: Initial, errors: EntryState['errors']) => ReactNode;
}) {
  const [state, formAction, pending] = useActionState(async (previous: EntryState, form: FormData) => {
    const next = await action(previous, form);
    if (next.saved > previous.saved) onDone?.(next);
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
      {children(field, shows, values, state.errors)}
      <button type="submit" disabled={pending} className={`${submitClass} w-full`}>
        {pending ? 'Saving' : submitLabel}
      </button>
    </form>
  );
}

const numberProps = { type: 'text', inputMode: 'decimal', autoComplete: 'off' } as const;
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
  fibreG: number | null;
  day: string;
  loggedAt: string;
  isEstimate: boolean;
  sourceNote: string | null;
  /** The foods a worked-out entry was made from. Empty for one typed as a total. */
  lines?: FoodLine[];
};

export type WorkoutEntry = {
  id: string;
  name: string;
  kcal: number;
  minutes: number;
  isEstimate: boolean;
  activity: string | null;
  day: string;
  /** The time to show, if there is one: see `workoutTime`. */
  at: string | null;
  /** Set for a gym session, which opens on its own screen: here its sets and its workout could come to disagree. */
  gymSessionId: string | null;
  /** A run, Hyrox session or sim, which opens on its own screen as a gym session does. */
  timed: boolean;
};

const energyLabel = (unit: EnergyUnit) => `Energy (${unit === 'kj' ? 'kJ' : 'kcal'})`;

function FoodFields({ field, shows, unit }: { field: FieldFn; shows: ShowsFn; unit: EnergyUnit }) {
  return (
    <>
      {field('name', 'Name', { type: 'text', autoComplete: 'off', enterKeyHint: 'next' })}
      {field('value', energyLabel(unit), { ...numberProps, enterKeyHint: 'done' })}
      <MoreDetail summary="Macros and day" open={shows(['proteinG', 'carbsG', 'fatG', 'fibreG', 'day'])}>
        <div className="grid grid-cols-2 gap-2">
          {field('proteinG', 'Protein (g)', numberProps)}
          {field('carbsG', 'Carbs (g)', numberProps)}
          {field('fatG', 'Fat (g)', numberProps)}
          {field('fibreG', 'Fibre (g)', numberProps)}
        </div>
        {field('day', 'Day', dayProps)}
      </MoreDetail>
    </>
  );
}

export function AddFoodForm({
  unit,
  defaultDay,
  onLogged,
}: {
  unit: EnergyUnit;
  defaultDay: string;
  onLogged?: (entry: LoggedEntry) => void;
}) {
  return (
    <EntryForm
      key={defaultDay}
      label="Add food"
      action={addFood}
      initial={{ day: defaultDay }}
      submitLabel="Log food"
      onDone={(state) => state.logged && onLogged?.(state.logged)}
    >
      {(field, shows) => <FoodFields field={field} shows={shows} unit={unit} />}
    </EntryForm>
  );
}

/** A macro as the edit form shows it: to one decimal, never 0.7650000000000001. */
const optionalText = (n: number | null) => (n === null ? '' : String(Math.round(n * 10) / 10));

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

/** A resting entry: reads like a transaction, and the whole row opens it for editing, here or at `href`. */
function EntryLine({
  name,
  detail,
  kcal,
  unit,
  burnt,
  estimate = false,
  note = null,
  ...open
}: {
  name: string;
  detail: string;
  kcal: number;
  unit: EnergyUnit;
  burnt: boolean;
  estimate?: boolean;
  note?: string | null;
} & ({ onOpen: () => void } | { href: string })) {
  const [figure, unitName] = splitEnergy(kcal, unit);
  const label = `Edit ${name}, ${figure} ${unitName}${burnt ? ' burnt' : ''}`;
  const className =
    '-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 text-left transition-colors hover:bg-ground';
  const content = (
    <>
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
        <span className="block text-xs leading-4 font-semibold text-muted">
          {detail}
          {estimate && (
            <span className="ml-2 rounded-full bg-sunken px-2 py-0.5 text-xs font-bold text-muted">estimate</span>
          )}
        </span>
        {note && <span className={`block ${noteText}`}>{note}</span>}
      </span>
      <span className={`shrink-0 text-right text-[0.9375rem] font-bold ${burnt ? 'text-mint-ink' : ''}`}>
        {figure}
        <span className="ml-1 text-xs font-semibold text-muted">{burnt ? `${unitName} burnt` : unitName}</span>
      </span>
    </>
  );
  return 'href' in open ? (
    <Link href={open.href} aria-label={label} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={open.onOpen} aria-label={label} className={className}>
      {content}
    </button>
  );
}

/** Says when it is under way: it can wait for a change of the same workout that is being sent. */
function DeleteButton({ name }: { name: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      aria-label={pending ? undefined : `Delete ${name}`}
      disabled={pending}
      className={dangerButton}
    >
      <TrashIcon size={18} />
      {pending ? 'Deleting' : 'Delete'}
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
        <DeleteButton name={name} />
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
          {entry.lines && entry.lines.length > 0 ? (
            <FoodLinesForm entry={{ ...entry, lines: entry.lines }} unit={unit} onDone={() => setEditing(false)} />
          ) : (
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
                fibreG: optionalText(entry.fibreG),
                day: entry.day,
              }}
              extra={<input type="hidden" name="id" value={entry.id} />}
            >
              {(field, shows) => <FoodFields field={field} shows={shows} unit={unit} />}
            </EntryForm>
          )}
        </EditPanel>
      ) : (
        <EntryLine
          name={entry.name}
          detail={time}
          kcal={entry.kcal}
          unit={unit}
          burnt={false}
          estimate={entry.isEstimate}
          note={entry.sourceNote}
          onOpen={() => setEditing(true)}
        />
      )}
    </li>
  );
}

function WorkoutFields({
  field,
  shows,
  activity,
  estimate,
}: {
  field: FieldFn;
  shows: ShowsFn;
  activity: string;
  /** The estimate a blank energy field stands for now. */
  estimate?: number;
}) {
  return (
    <>
      <label className={fieldLabel}>
        Activity
        <select name="activity" defaultValue={activity} data-autofocus="" className={input}>
          <option value="">Not listed</option>
          {ACTIVITIES.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </select>
      </label>
      {field('name', 'Name', { type: 'text', autoComplete: 'off', enterKeyHint: 'next' })}
      <div className="grid grid-cols-2 gap-2">
        {field('minutes', 'Minutes', { type: 'number', inputMode: 'numeric', step: 1, enterKeyHint: 'next' })}
        {field('kcal', 'Burnt (kcal)', {
          ...numberProps,
          enterKeyHint: 'done',
          ...(estimate === undefined ? {} : { placeholder: `about ${estimate}` }),
        })}
      </div>
      <p className={noteText}>Choose an activity and you can leave the name and energy blank. The energy is then estimated from your weight.</p>
      <MoreDetail summary="Another day" open={shows(['day'])}>
        {field('day', 'Day', dayProps)}
      </MoreDetail>
    </>
  );
}

export function AddWorkoutForm({ defaultDay }: { defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add workout" action={addWorkoutEntry} initial={{ day: defaultDay }} submitLabel="Add workout">
      {(field, shows, values) => <WorkoutFields field={field} shows={shows} activity={values.activity ?? ''} />}
    </EntryForm>
  );
}

/** The panel that edits or deletes a workout, in the place of its row. Not for one with a screen of its own. */
export function WorkoutEditor({ entry, onClose }: { entry: WorkoutEntry; onClose: () => void }) {
  const { withdraw } = useOfflineQueue();
  const remove = async (form: FormData) => {
    // A Mark done that made it may still wait to be sent again, and would bring it back.
    await withdraw(entry.id);
    await deleteWorkoutEntry(form);
  };
  return (
    <EditPanel onCancel={onClose} deleteAction={remove} id={entry.id} name={entry.name}>
      <EntryForm
        label={`Edit ${entry.name}`}
        action={updateWorkoutEntry}
        submitLabel="Save"
        onDone={onClose}
        initial={{
          activity: entry.activity ?? '',
          name: entry.name,
          // Blank keeps an estimate an estimate, so new minutes work it out again.
          kcal: entry.isEstimate ? '' : String(entry.kcal),
          minutes: String(entry.minutes),
          day: entry.day,
        }}
        extra={<input type="hidden" name="id" value={entry.id} />}
      >
        {(field, shows, values) => (
          <WorkoutFields
            field={field}
            shows={shows}
            activity={values.activity ?? ''}
            estimate={entry.isEstimate ? entry.kcal : undefined}
          />
        )}
      </EntryForm>
    </EditPanel>
  );
}

export function WorkoutRow({ entry, unit }: { entry: WorkoutEntry; unit: EnergyUnit }) {
  const [editing, setEditing] = useState(false);
  const line = {
    name: entry.name,
    detail: `${entry.at === null ? '' : `${clock.format(new Date(entry.at))} · `}${entry.minutes} min`,
    kcal: entry.kcal,
    unit,
    burnt: true,
    estimate: entry.isEstimate,
  };
  return (
    <li className="border-t border-line first:border-t-0">
      {entry.gymSessionId !== null ? (
        <EntryLine {...line} href={`/gym/${entry.gymSessionId}`} />
      ) : entry.timed ? (
        <EntryLine {...line} href={`/timed/${entry.id}`} />
      ) : editing ? (
        <WorkoutEditor entry={entry} onClose={() => setEditing(false)} />
      ) : (
        <EntryLine {...line} onOpen={() => setEditing(true)} />
      )}
    </li>
  );
}

export function WeighInForm({ defaultDay }: { defaultDay: string }) {
  return (
    <EntryForm key={defaultDay} label="Add weigh-in" action={saveWeighIn} initial={{ day: defaultDay }} submitLabel="Save weigh-in">
      {(field) => (
        <>
          <div className="grid grid-cols-2 gap-2">
            {field('weightKg', 'Weight (kg)', numberProps)}
            {field('day', 'Day', dayProps)}
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-1.5 text-sm font-bold">From an InBody scan (optional)</legend>
            <div className="grid grid-cols-2 items-end gap-2">
              {field('bodyFatPct', 'Body fat (%)', numberProps)}
              {field('muscleKg', 'Skeletal muscle (kg)', numberProps)}
            </div>
            <p className={noteText}>Scan at the same time of day, before training and eating.</p>
          </fieldset>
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

/**
 * A carried figure and the button that undoes it, or puts an undone one back. `weekStart` is
 * the week the figure went into. One per carry, so its message stays as the page redraws.
 */
export function CarryToggle({ text, weekStart, on }: { text: string; weekStart: string; on: boolean }) {
  const [state, action, pending] = useActionState(setCarry, { message: null, error: null } as CarryState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="weekStart" value={weekStart} />
      <input type="hidden" name="on" value={on ? 'false' : 'true'} />
      <div className="flex items-center justify-between gap-3">
        <p className={noteText}>{text}</p>
        <button type="submit" disabled={pending} className={`${secondaryPair} shrink-0`}>
          {on ? 'Undo' : 'Put back'}
        </button>
      </div>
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
