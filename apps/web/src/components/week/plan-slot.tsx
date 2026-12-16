'use client';

import { useActionState, useState, useTransition } from 'react';
import {
  addPlanItemsAction,
  confirmPlanItemAction,
  copyLastWeekAction,
  logPlanItemPortionAction,
  removePlanItemAction,
  setPlanItemEatersAction,
  skipPlanItemAction,
  undoConfirmAction,
  unskipPlanItemAction,
  type PlanResult,
} from '@/app/(app)/week/actions';
import { formatLongDay, formatShortWeekday, type Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { Slot } from '@/domain/forecast';
import { SLOT_NAMES } from '@/domain/plan';
import type { EaterView } from '@/server/eaters';
import type { PlanItemView } from '@/server/plan';
import { EnergyText } from '../energy-text';
import { formAlert, initialEntryState, type EntryState } from '../entry-state';
import { CloseIcon, PlusIcon, TrashIcon } from '../icons';
import { MealPicker, type RecipeOption } from '../meal-picker';
import { MoreDetail } from '../more-detail';
import { useOfflineQueue } from '../offline-queue';
import {
  dangerButton,
  errorText,
  fieldLabel,
  input,
  noteText,
  panel,
  primaryButton,
  primaryPair,
  quietButton,
  secondaryButton,
  secondaryPair,
  sectionTitle,
} from '../ui';
import { useOnline } from '../use-online';

const OFFLINE_NOTE = "You're offline. This needs a connection.";

type FormAction = (previous: EntryState, form: FormData) => Promise<EntryState>;

/** Shown once at the top of a screen whose buttons need a connection. */
export function OfflineNote() {
  const online = useOnline();
  if (online) return null;
  return (
    <p role="status" className="rounded-2xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral-ink">
      {OFFLINE_NOTE}
    </p>
  );
}

/** Marks a change made offline that is queued until the connection returns. */
export function WaitingToSync() {
  return (
    <span role="status" className="rounded-full bg-sunken px-2 py-0.5 text-xs font-bold whitespace-nowrap text-muted">
      waiting to sync
    </span>
  );
}

/** A form's state; `onStart` runs as it is sent, `onDone` after a save that worked. */
function usePlanForm(action: FormAction, onDone?: () => void, onStart?: () => void) {
  return useActionState(async (previous: EntryState, form: FormData) => {
    onStart?.();
    const next = await action(previous, form);
    if (next.saved > previous.saved) onDone?.();
    return next;
  }, initialEntryState);
}

function FieldError({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <span role="alert" className={errorText}>
      {message}
    </span>
  );
}

/** A checkbox drawn as a chip: the box covers the chip, so a tap anywhere on it ticks it. */
function Chip({
  name,
  value,
  defaultChecked,
  label,
  children,
  wide = false,
}: {
  name: string;
  value: string;
  defaultChecked: boolean;
  label?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <label
      className={`relative flex min-h-11 items-center justify-center rounded-2xl text-sm font-bold text-ink ring-[1.5px] ring-line ring-inset transition-colors has-checked:bg-ink has-checked:text-white has-checked:ring-ink ${
        wide ? 'px-4' : 'flex-col px-1 py-1.5 leading-4'
      }`}
    >
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        aria-label={label}
        className="absolute inset-0 cursor-pointer appearance-none rounded-2xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink"
      />
      {children}
    </label>
  );
}

function EaterChips({ eaters, ticked, error }: { eaters: EaterView[]; ticked: (id: string) => boolean; error?: string }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1.5 text-sm font-semibold text-muted">Who’s eating</legend>
      <div className="flex flex-wrap gap-2">
        {eaters.map((e) => (
          <Chip key={e.id} name="eaterIds" value={e.id} defaultChecked={ticked(e.id)} wide>
            {e.name}
          </Chip>
        ))}
      </div>
      <FieldError message={error} />
    </fieldset>
  );
}

/** Plans a meal in one slot on any of the week's days. */
function AddPlanForm({
  slot,
  weekStart,
  days,
  selectedDay,
  eaters,
  recipes,
  unit,
  onClose,
}: {
  slot: Slot;
  weekStart: Day;
  days: Day[];
  selectedDay: Day;
  eaters: EaterView[];
  recipes: RecipeOption[];
  unit: EnergyUnit;
  onClose: () => void;
}) {
  const online = useOnline();
  const [state, formAction, pending] = usePlanForm(addPlanItemsAction, onClose);
  const kept = state.values;
  const listed = (field: string, id: string) => (kept ? (kept[field] ?? '').split(',').includes(id) : null);
  const name = SLOT_NAMES[slot];
  const formError = state.errors.form ?? state.errors.weekStart ?? state.errors.slot ?? state.errors.recipeId;
  return (
    <form
      action={formAction}
      aria-label={`Add to ${name}`}
      noValidate
      key={kept ? JSON.stringify(kept) : 'new'}
      className="mb-3 flex flex-col gap-4 rounded-2xl p-4 ring-[1.5px] ring-line"
    >
      <input type="hidden" name="slot" value={slot} />
      <input type="hidden" name="weekStart" value={weekStart} />
      {formError && (
        <p role="alert" className={errorText}>
          {formError}
        </p>
      )}
      <MealPicker recipes={recipes} unit={unit} initialId={kept?.recipeId} />
      <EaterChips eaters={eaters} ticked={(id) => listed('eaterIds', id) ?? true} error={state.errors.eaterIds} />
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-1.5 text-sm font-semibold text-muted">Days</legend>
        <div className="grid grid-cols-4 gap-2">
          {days.map((day) => (
            <Chip
              key={day}
              name="days"
              value={day}
              defaultChecked={listed('days', day) ?? day === selectedDay}
              label={formatLongDay(day)}
            >
              <span aria-hidden="true" className="text-xs">
                {formatShortWeekday(day)}
              </span>
              <span aria-hidden="true">{Number(day.slice(8))}</span>
            </Chip>
          ))}
        </div>
        <FieldError message={state.errors.days} />
      </fieldset>
      <div className="flex flex-wrap gap-1">
        <button type="submit" disabled={pending || !online} className={primaryButton}>
          {pending ? 'Adding' : 'Add'}
        </button>
        <button type="button" onClick={onClose} className={quietButton}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const portionWord = (n: number) => (n === 1 ? 'portion' : 'portions');

/** "You, Sam · 1.8 portions"; the portions only when someone besides the owner eats. */
function eatersText(item: Pick<PlanItemView, 'eaters' | 'portionsTotal'>): string {
  const names = item.eaters.map((e) => e.name).join(', ');
  if (!item.eaters.some((e) => !e.isOwner)) return names;
  return `${names} · ${item.portionsTotal.toFixed(1)} ${portionWord(item.portionsTotal)}`;
}

/**
 * One planned meal opened in place: who eats it, removing it, and, on its day or later,
 * Confirm, Log a different portion, Skip and Undo. `onDone` runs after a change of eaters
 * or a removal that worked.
 */
export function PlanItemPanel({
  item,
  eaters,
  unit,
  today,
  onDone,
}: {
  item: PlanItemView;
  eaters: EaterView[];
  unit: EnergyUnit;
  today: Day;
  onDone?: () => void;
}) {
  const online = useOnline();
  const [error, setError] = useState<string | null>(null);
  const queue = useOfflineQueue();
  const waiting = queue.pending(item.id);
  // Only the latest thing tried here shows its refusal, so an old one never lingers.
  const [latest, setLatest] = useState<'change' | 'eaters' | 'portion' | null>(null);
  const [changing, start] = useTransition();
  const [eaterState, eaterAction, savingEaters] = usePlanForm(setPlanItemEatersAction, onDone, () => setLatest('eaters'));
  const [portionState, portionAction, logging] = usePlanForm(logPlanItemPortionAction, undefined, () =>
    setLatest('portion'),
  );
  const busy = changing || savingEaters || logging;
  const off = busy || !online;
  const ownerFactor = eaters.find((e) => e.isOwner)?.factor ?? 1;
  const reached = item.day <= today;

  const run = (change: () => Promise<PlanResult | null>, closeAfter = false) =>
    start(async () => {
      setLatest('change');
      setError(null);
      const result = await change();
      setError(result?.error ?? null);
      if (result && !result.error && closeAfter) onDone?.();
    });
  // Confirm and Skip work offline too: they wait in the queue until the connection returns.
  const confirmOrQueue = () =>
    run(() => queue.sendOrQueue({ kind: 'confirm', planItemId: item.id }, () => confirmPlanItemAction(item.id)));
  const skipOrQueue = () =>
    run(() => queue.sendOrQueue({ kind: 'skip', planItemId: item.id }, () => skipPlanItemAction(item.id)));
  const remove = () =>
    run(() => {
      const form = new FormData();
      form.set('id', item.id);
      return removePlanItemAction(form);
    }, true);

  const keptEaters = eaterState.values?.eaterIds?.split(',');
  const eaterErrors = latest === 'eaters' ? eaterState.errors : {};
  const portionErrors = latest === 'portion' ? portionState.errors : {};
  const formError =
    (latest === 'change' ? error : null) ?? formAlert(eaterErrors, ['eaterIds']) ?? formAlert(portionErrors, ['portions']);

  return (
    <div className="mb-3 flex flex-col gap-4 rounded-2xl p-4 ring-[1.5px] ring-line" aria-busy={busy}>
      {formError && (
        <p role="alert" className={errorText}>
          {formError}
        </p>
      )}

      {reached && item.status === 'planned' && item.ownerEats && (
        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || waiting} onClick={confirmOrQueue} className={primaryPair}>
              Confirm
            </button>
            <button type="button" disabled={busy || waiting} onClick={skipOrQueue} className={secondaryPair}>
              Skip
            </button>
          </div>
          {waiting && (
            <p className="pt-1">
              <WaitingToSync />
            </p>
          )}
          <MoreDetail summary="Log a different portion" open={Boolean(portionErrors.portions)}>
            <form
              action={portionAction}
              noValidate
              aria-label={`Log a different portion of ${item.recipeName}`}
              key={portionState.values?.portions ?? 'new'}
              className="flex items-end gap-2"
            >
              <input type="hidden" name="id" value={item.id} />
              <label className={`${fieldLabel} flex-1`}>
                Portions
                <input
                  name="portions"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0.1"
                  max="10"
                  defaultValue={portionState.values?.portions ?? String(ownerFactor)}
                  aria-invalid={portionErrors.portions ? true : undefined}
                  className={input}
                />
              </label>
              <button type="submit" disabled={off} className={secondaryButton}>
                Log
              </button>
            </form>
            <FieldError message={portionErrors.portions} />
          </MoreDetail>
        </div>
      )}

      {item.status !== 'planned' && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-muted">
            {item.status === 'confirmed' ? (
              <>
                Logged{item.owner && <> · <EnergyText kcal={item.owner.kcal} unit={unit} /></>}
              </>
            ) : (
              'Skipped'
            )}
          </p>
          <button
            type="button"
            disabled={off}
            onClick={() => run(() => (item.status === 'confirmed' ? undoConfirmAction(item.id) : unskipPlanItemAction(item.id)))}
            className={secondaryPair}
          >
            Undo
          </button>
        </div>
      )}

      <form
        action={eaterAction}
        noValidate
        aria-label={`Who eats ${item.recipeName}`}
        key={`${item.eaters.map((e) => e.id).join()}:${eaterState.saved}:${keptEaters?.join() ?? ''}`}
        className="flex flex-col gap-3"
      >
        <input type="hidden" name="id" value={item.id} />
        <EaterChips
          eaters={eaters}
          ticked={(id) => (keptEaters ? keptEaters.includes(id) : item.eaters.some((e) => e.id === id))}
          error={eaterErrors.eaterIds}
        />
        <div className="flex flex-wrap items-center gap-1">
          <button type="submit" disabled={off} className={secondaryButton}>
            {savingEaters ? 'Saving' : 'Save'}
          </button>
          <button type="button" disabled={off} onClick={remove} className={dangerButton}>
            <TrashIcon size={18} />
            Remove
          </button>
        </div>
      </form>
    </div>
  );
}

function PlanRow({
  item,
  eaters,
  unit,
  today,
}: {
  item: PlanItemView;
  eaters: EaterView[];
  unit: EnergyUnit;
  today: Day;
}) {
  const [open, setOpen] = useState(false);
  const waiting = useOfflineQueue().pending(item.id);
  return (
    <li className="border-t border-line first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 text-left transition-colors hover:bg-ground"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] leading-5 font-bold">{item.recipeName}</span>
          <span className="block text-xs leading-5 font-semibold text-muted">
            {eatersText(item)}
            {item.hasEstimate && (
              <span className="ml-2 rounded-full bg-sunken px-2 py-0.5 text-xs font-bold text-muted">estimate</span>
            )}
            {item.status !== 'planned' && (
              <span
                className={`ml-2 rounded-full px-2 py-0.5 text-xs font-bold ${
                  item.status === 'confirmed' ? 'bg-mint-soft text-mint-ink' : 'bg-sunken text-muted'
                }`}
              >
                {item.status === 'confirmed' ? 'Logged' : 'Skipped'}
              </span>
            )}
            {waiting && (
              <span className="ml-2">
                <WaitingToSync />
              </span>
            )}
          </span>
        </span>
        <span className="shrink-0 text-right text-[0.9375rem] font-bold">
          {item.owner ? (
            <EnergyText kcal={item.owner.kcal} unit={unit} />
          ) : (
            <span className="text-sm font-semibold text-muted">not eating</span>
          )}
        </span>
      </button>
      {open && <PlanItemPanel item={item} eaters={eaters} unit={unit} today={today} onDone={() => setOpen(false)} />}
    </li>
  );
}

/** One meal time of the shown day: its planned meals, and a form to plan another. */
export function PlanSlot({
  slot,
  items,
  eaters,
  recipes,
  unit,
  today,
  weekStart,
  days,
  selectedDay,
}: {
  slot: Slot;
  items: PlanItemView[];
  eaters: EaterView[];
  recipes: RecipeOption[];
  unit: EnergyUnit;
  today: Day;
  weekStart: Day;
  days: Day[];
  selectedDay: Day;
}) {
  const online = useOnline();
  const [adding, setAdding] = useState(false);
  const name = SLOT_NAMES[slot];
  const titleId = `slot-${selectedDay}-${slot}`;
  return (
    <section aria-labelledby={titleId} className={`${panel} px-5 pt-2 pb-2`}>
      <div className="flex min-h-12 items-center justify-between gap-3">
        <h2 id={titleId} className={sectionTitle}>
          {name}
        </h2>
        <button
          type="button"
          aria-label={`Add to ${name}`}
          aria-expanded={adding}
          disabled={!online && !adding}
          onClick={() => setAdding(!adding)}
          className="-mr-2 grid size-11 place-items-center rounded-full text-ink hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-55"
        >
          {adding ? <CloseIcon size={20} /> : <PlusIcon size={20} />}
        </button>
      </div>
      {adding && (
        <AddPlanForm
          key={selectedDay}
          slot={slot}
          weekStart={weekStart}
          days={days}
          selectedDay={selectedDay}
          eaters={eaters}
          recipes={recipes}
          unit={unit}
          onClose={() => setAdding(false)}
        />
      )}
      {items.length === 0 ? (
        <p className={`${noteText} pb-2`}>Nothing planned.</p>
      ) : (
        <ul>
          {items.map((item) => (
            <PlanRow key={item.id} item={item} eaters={eaters} unit={unit} today={today} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Copies last week's plan into this empty week. Disabled while it runs, so a double tap copies once. */
export function CopyLastWeekButton({ weekStart }: { weekStart: Day }) {
  const online = useOnline();
  const [error, formAction, pending] = useActionState(
    async (_previous: string | null, form: FormData) => (await copyLastWeekAction(form)).error ?? null,
    null,
  );
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="weekStart" value={weekStart} />
      <button type="submit" disabled={pending || !online} className={`${secondaryButton} self-start`}>
        {pending ? 'Copying' : 'Copy last week'}
      </button>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </form>
  );
}
