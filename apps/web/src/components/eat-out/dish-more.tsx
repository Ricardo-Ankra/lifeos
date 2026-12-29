'use client';

import { useId, useState, useTransition, type FormEvent } from 'react';
import { correctDishAction, setDishHiddenAction, type CorrectAnswer } from '@/app/(app)/eat-out/actions';
import { safeSourceUrl } from '@/domain/dish-figures';
import { formatEnergy, kcalToKj, type EnergyUnit } from '@/domain/energy';
import type { Figures } from '@/domain/nutrition';
import { typedNumber } from '@/domain/typed-number';
import type { DishRef, RestaurantRef } from '@/server/eat-out/dishes';
import { SOMETHING_WRONG } from '@/server/errors';
import { MoreDetail } from '../more-detail';
import { errorText, fieldLabel, input, noteText, quietButton, secondaryButton } from '../ui';

const SCALE_NOTE = 'Leave protein, carbs, fat and fibre blank to scale them.';
const numberProps = { type: 'text', inputMode: 'decimal', autoComplete: 'off' } as const;

export type SavedFigure = { restaurantId: string; dishId: string };

/** The host of a source address, or null when it is not a plain web address. */
function sourceHost(url: string | null): { href: string; host: string } | null {
  const safe = safeSourceUrl(url);
  return safe === null ? null : { href: safe, host: new URL(safe).hostname.replace(/^www\./, '') };
}

/** A blank field is not given. Anything typed goes to the server to be checked. */
function givenNumber(raw: string): number | undefined {
  return raw.trim() === '' ? undefined : typedNumber(raw);
}

type Macros = { proteinG: string; carbsG: string; fatG: string; fibreG: string };
type FormField = 'energy' | keyof Macros;
const NO_MACROS: Macros = { proteinG: '', carbsG: '', fatG: '', fibreG: '' };

/** The field a refusal is about, from its message; null when it is about the whole form. */
function failedField(message: string): FormField | null {
  if (message.startsWith('Enter calories')) return 'energy';
  if (message.startsWith('Protein')) return 'proteinG';
  if (message.startsWith('Carbs')) return 'carbsG';
  if (message.startsWith('Fat')) return 'fatG';
  if (message.startsWith('Fibre')) return 'fibreG';
  return null;
}

const rounded = (value: number) => String(Math.round(value));

/**
 * The owner's own figure, in their unit. Starts on the figure in use, with the macros blank, and
 * goes back to that once a figure is saved. `onSavedNote` shows or hides "Saved." outside the form,
 * so the note stays when a new figure starts the form again.
 */
function FigureForm({
  name,
  where,
  dish,
  figure,
  unit,
  online,
  onSaved,
  onSavedNote,
}: {
  name: string;
  where: RestaurantRef;
  dish: DishRef;
  figure: Figures;
  unit: EnergyUnit;
  online: boolean;
  onSaved?: (saved: SavedFigure) => void;
  onSavedNote: (show: boolean) => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const [energy, setEnergy] = useState(rounded(unit === 'kj' ? kcalToKj(figure.kcal) : figure.kcal));
  const [macros, setMacros] = useState<Macros>(NO_MACROS);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const failed = error === null ? null : failedField(error);

  const save = (e: FormEvent) => {
    e.preventDefault();
    onSavedNote(false);
    // A blank energy is not a number, so the server says what to enter.
    const value = typedNumber(energy);
    start(async () => {
      let result: CorrectAnswer;
      try {
        result = await correctDishAction(where, dish, {
          value,
          unit,
          proteinG: givenNumber(macros.proteinG),
          carbsG: givenNumber(macros.carbsG),
          fatG: givenNumber(macros.fatG),
          fibreG: givenNumber(macros.fibreG),
        });
      } catch {
        result = { error: SOMETHING_WRONG };
      }
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setError(null);
      setEnergy(rounded(value));
      setMacros(NO_MACROS);
      onSavedNote(true);
      onSaved?.(result);
    });
  };

  /** Props that mark a field as the one refused, and point it at the message. */
  const invalid = (field: FormField) =>
    failed === field ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};

  const macroField = (key: keyof Macros, label: string) => (
    <label className={fieldLabel}>
      {label}
      <input
        {...numberProps}
        {...invalid(key)}
        value={macros[key]}
        onChange={(e) => {
          onSavedNote(false);
          setMacros((m) => ({ ...m, [key]: e.target.value }));
        }}
        className={`${input} px-3`}
      />
    </label>
  );

  return (
    <form
      aria-label={`Your figure for ${name}`}
      aria-describedby={error !== null && failed === null ? errorId : undefined}
      onSubmit={save}
      noValidate
      className="flex flex-col gap-3"
    >
      <label className={fieldLabel}>
        {`Energy (${unit === 'kj' ? 'kJ' : 'kcal'})`}
        <input
          {...numberProps}
          {...invalid('energy')}
          value={energy}
          onChange={(e) => {
            onSavedNote(false);
            setEnergy(e.target.value);
          }}
          className={input}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        {macroField('proteinG', 'Protein (g)')}
        {macroField('carbsG', 'Carbs (g)')}
        {macroField('fatG', 'Fat (g)')}
        {macroField('fibreG', 'Fibre (g)')}
      </div>
      <p className={noteText}>{SCALE_NOTE}</p>
      {error && (
        <p id={errorId} role="alert" className={errorText}>
          {error}
        </p>
      )}
      <button type="submit" disabled={pending || !online} className={`${secondaryButton} w-full`}>
        {pending ? 'Saving' : 'Save figure'}
      </button>
    </form>
  );
}

/** Hides a saved dish, or brings a hidden one back. The page is read again once it is saved. */
function useHide(dishId: string) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (hidden: boolean) =>
    start(async () => {
      let result: { error?: string };
      try {
        result = await setDishHiddenAction(dishId, hidden);
      } catch {
        result = { error: SOMETHING_WRONG };
      }
      setError(result.error ?? null);
    });
  return { error, pending, run };
}

/** On a hidden dish in the rest of the menu: puts it back among the dishes that can be picked. */
export function BringBack({ dishId, online }: { dishId: string; online: boolean }) {
  const { error, pending, run } = useHide(dishId);
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending || !online}
        onClick={() => run(false)}
        className={`${secondaryButton} self-start`}
      >
        Bring back
      </button>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </div>
  );
}

function NotForMe({ dishId, online }: { dishId: string; online: boolean }) {
  const { error, pending, run } = useHide(dishId);
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={pending || !online}
        onClick={() => run(true)}
        className={`${quietButton} self-start ring-[1.5px] ring-line ring-inset disabled:cursor-not-allowed disabled:opacity-55`}
      >
        Not for me
      </button>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Under a dish card: why a menu figure was turned down, where the figure came from, the owner's
 * own figure and, on picks only, Not for me. Names and addresses are shown as plain text; only a
 * plain web address becomes a link.
 */
export function DishMore({
  name,
  where,
  dish,
  figure,
  rejectedKcal,
  note,
  sourceUrl,
  unit,
  online,
  hideable = false,
  onSaved,
}: {
  name: string;
  where: RestaurantRef;
  dish: DishRef;
  figure: Figures;
  rejectedKcal: number | null;
  note: string;
  sourceUrl: string | null;
  unit: EnergyUnit;
  online: boolean;
  /** Picks only: a saved dish the owner can turn down. */
  hideable?: boolean;
  onSaved?: (saved: SavedFigure) => void;
}) {
  const source = sourceHost(sourceUrl);
  const dishId = 'dishId' in dish ? dish.dishId : null;
  const [savedNote, setSavedNote] = useState(false);
  return (
    <MoreDetail summary="More" open={false}>
      {rejectedKcal !== null && (
        <p className="text-sm leading-5 font-semibold">
          {`The menu lists ${formatEnergy(rejectedKcal, unit)}, which looks wrong for this dish.`}
        </p>
      )}
      <div className="flex flex-col">
        <p className={noteText}>{note}</p>
        {source && (
          <p className={`${noteText} flex flex-wrap items-center gap-x-1`}>
            <span>Source</span>
            <a
              href={source.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 min-w-11 items-center font-bold break-all text-ink underline underline-offset-2"
            >
              {source.host}
            </a>
          </p>
        )}
      </div>
      <div className="flex flex-col">
        {/* Keyed by the figure, so a figure changed anywhere is the form's new starting point. */}
        <FigureForm
          key={figure.kcal}
          name={name}
          where={where}
          dish={dish}
          figure={figure}
          unit={unit}
          online={online}
          onSaved={onSaved}
          onSavedNote={setSavedNote}
        />
        {/* Always there, so a screen reader hears "Saved." when it is filled in. */}
        <p role="status" className={`${noteText} pt-2 empty:pt-0`}>
          {savedNote && 'Saved.'}
        </p>
      </div>
      {hideable && dishId !== null && <NotForMe dishId={dishId} online={online} />}
    </MoreDetail>
  );
}
