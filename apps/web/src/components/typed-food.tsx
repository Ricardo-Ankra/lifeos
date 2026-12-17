'use client';

import { useRef, useState, useTransition, type ChangeEvent, type FormEvent } from 'react';
import {
  labelTypedLineAction,
  logTypedAction,
  matchTypedLineAction,
  workOutPhotoAction,
  workOutTypedAction,
  type PhotoActionResult,
  type TypedFixResult,
  type TypedIngredient,
} from '@/app/(app)/today/actions';
import { searchFoodsAction } from '@/app/(app)/meals/actions';
import type { EnergyUnit } from '@/domain/energy';
import { addUp, forGrams, ZERO } from '@/domain/nutrition';
import type { LabelDraft } from '@/server/photo';
import type { WorkedLine } from '@/server/work-out';
import type { IngredientState } from '@/db/schema';
import type { EntryState } from './entry-state';
import { labelOf, LineList, type DisplayLine, type LineHandlers } from './meals/line-list';
import { NutritionSummary } from './meals/nutrition-summary';
import { LabelFood } from './label-food';
import { PhotoShrinkError, shrinkPhoto } from './photo-shrink';
import { photoEntryName } from './photo-text';
import { errorText, fieldLabel, input, noteText, primaryButton, secondaryButton } from './ui';
import { useOnline } from './use-online';

type TypedLine = {
  text: string;
  name: string;
  state: IngredientState;
  grams: number | null;
  amountGuessed: boolean;
  ingredient: TypedIngredient | null;
};

const MAX_GRAMS = 5000;
const problem = (errors: Record<string, string>): EntryState => ({ errors, values: null, saved: 0 });
const OK: EntryState = { errors: {}, values: null, saved: 0 };

const WORK_OUT_FAILED = "Couldn't work that out right now. Your text is kept, so try again in a moment.";
const PHOTO_FAILED = "Couldn't work that out right now. Try again in a moment.";
const PHOTO_UNREADABLE = "Couldn't open that photo. Try taking it again from the camera.";
const TRY_AGAIN = "Couldn't do that right now. Try again in a moment.";

/** A failed call (network, server) becomes an outcome, so the typed text is never lost to an error page. */
async function attempt<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await call();
  } catch {
    return fallback;
  }
}

const toTyped = (l: WorkedLine): TypedLine => ({
  text: l.text,
  name: l.name,
  state: l.state,
  grams: l.grams,
  amountGuessed: l.amountGuessed,
  ingredient: l.ingredient,
});

/** Type what you ate, have it worked out, fix any line, then log it. */
export function TypedFood({ unit }: { unit: EnergyUnit }) {
  const [text, setText] = useState('');
  const [lines, setLines] = useState<TypedLine[] | null>(null);
  const [textError, setTextError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fromPhoto, setFromPhoto] = useState(false);
  const [label, setLabel] = useState<LabelDraft | null>(null);
  const [pending, start] = useTransition();
  const [reading, setReading] = useState(false);
  const online = useOnline();
  const fileInput = useRef<HTMLInputElement>(null);

  const workOutText = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const result = await attempt(() => workOutTypedAction(text), { error: WORK_OUT_FAILED });
      if ('error' in result) {
        setTextError(result.error);
        return;
      }
      setTextError(null);
      setFromPhoto(false);
      setLines(result.lines.map(toTyped));
    });
  };

  const pickPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset at once, so picking the same photo again still fires onChange.
    e.target.value = '';
    if (!file) return;
    // Set outside the transition: updates made inside an async action are held until it settles.
    setReading(true);
    start(async () => {
      try {
        const result = await attempt<PhotoActionResult>(async () => {
          let photo: Blob;
          try {
            photo = await shrinkPhoto(file);
          } catch (err) {
            if (err instanceof PhotoShrinkError) return { error: PHOTO_UNREADABLE };
            throw err;
          }
          const form = new FormData();
          form.set('photo', photo, 'photo.jpg');
          form.set('note', text);
          return workOutPhotoAction(form);
        }, { error: PHOTO_FAILED });
        if ('error' in result) {
          setTextError(result.error);
          return;
        }
        setTextError(null);
        if (result.kind === 'meal') {
          setFromPhoto(true);
          setLines(result.lines.map(toTyped));
        } else {
          setLabel(result.label);
        }
      } finally {
        setReading(false);
      }
    });
  };

  const change = (index: number, patch: Partial<TypedLine>) =>
    setLines((current) => current && current.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const fixed = (index: number, result: TypedFixResult): EntryState => {
    if ('errors' in result) return problem(result.errors);
    change(index, { ingredient: result.ingredient });
    return OK;
  };
  const targetOf = (l: TypedLine) => ({ ingredientId: l.ingredient?.id ?? null, name: labelOf(l), state: l.state });

  const handlers: LineHandlers = {
    onGrams: async (key, grams) => {
      if (!(Number.isFinite(grams) && grams > 0 && grams <= MAX_GRAMS)) {
        return problem({ grams: 'Enter an amount above 0, up to 5,000 g.' });
      }
      change(Number(key), { grams, amountGuessed: false });
      return OK;
    },
    onMatch: async (key, choice) => {
      const line = lines?.[Number(key)];
      return line ? fixed(Number(key), await matchTypedLineAction(targetOf(line), choice)) : OK;
    },
    onLabel: async (key, labelInput) => {
      const line = lines?.[Number(key)];
      return line ? fixed(Number(key), await labelTypedLineAction(targetOf(line), labelInput)) : OK;
    },
    onRemove: async (key) => {
      setLines((current) => current && current.filter((_, i) => i !== Number(key)));
      return OK;
    },
    search: searchFoodsAction,
  };

  const backToForm = () => {
    setLines(null);
    setFromPhoto(false);
    setLabel(null);
  };

  if (label !== null) {
    return (
      <LabelFood
        draft={label}
        unit={unit}
        onChange={backToForm}
        onDone={() => {
          setText('');
          setFormError(null);
          setTextError(null);
          backToForm();
        }}
      />
    );
  }

  if (lines === null) {
    return (
      <form aria-label="What did you eat?" onSubmit={workOutText} className="flex flex-col gap-3">
        <label className={fieldLabel}>
          What did you eat?
          <input
            name="text"
            data-autofocus=""
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="2 egg, 50 g bread"
            autoComplete="off"
            enterKeyHint="go"
            aria-invalid={textError ? true : undefined}
            className={input}
          />
          {textError && (
            <span role="alert" className={errorText}>
              {textError}
            </span>
          )}
        </label>
        <button type="submit" disabled={pending} className={`${primaryButton} w-full`}>
          {pending && !reading ? 'Working it out' : 'Work it out'}
        </button>
        <input ref={fileInput} type="file" accept="image/*" aria-label="Photo of your food" onChange={pickPhoto} className="hidden" />
        <button type="button" onClick={() => fileInput.current?.click()} disabled={pending || !online} className={`${secondaryButton} w-full`}>
          {reading ? 'Reading the photo' : 'Snap a photo'}
        </button>
        <p className={noteText}>{online ? 'Typed words go with the photo.' : 'Needs a connection'}</p>
      </form>
    );
  }

  const display: DisplayLine[] = lines.map((l, i) => ({
    key: String(i),
    text: l.text,
    name: l.name,
    grams: l.grams,
    amountGuessed: l.amountGuessed,
    kcal: l.grams !== null && l.ingredient ? forGrams(l.ingredient.per100g, l.grams).kcal : null,
    source: l.ingredient?.source ?? null,
    per100g: l.ingredient?.per100g ?? null,
  }));
  const counted = lines.flatMap((l) => (l.grams !== null && l.ingredient ? [forGrams(l.ingredient.per100g, l.grams)] : []));
  const needsFixing = lines.filter((l) => l.grams === null || l.ingredient === null).map(labelOf);
  const total = counted.length > 0 ? addUp(counted) : ZERO;

  const log = () => {
    start(async () => {
      const ready = lines.flatMap((l) => (l.grams !== null && l.ingredient ? [{ name: labelOf(l), grams: l.grams, ingredientId: l.ingredient.id, amountGuessed: l.amountGuessed }] : []));
      const result = await attempt(() => logTypedAction({ text: fromPhoto ? photoEntryName(text, lines.map(labelOf)) : text, lines: ready }), problem({ form: TRY_AGAIN }));
      if (Object.keys(result.errors).length > 0) {
        setFormError(result.errors.form ?? result.errors.text ?? null);
        return;
      }
      setText('');
      setFromPhoto(false);
      setLines(null);
      setFormError(null);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <LineList lines={display} unit={unit} emptyText="Nothing left to log. Change the text and work it out again." {...handlers} />
      <NutritionSummary total={total} perPortion={total} portions={1} needsFixing={needsFixing} unit={unit} single />
      {formError && (
        <p role="alert" className={errorText}>
          {formError}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={backToForm} disabled={pending} className={secondaryButton}>
          Change
        </button>
        <button type="button" onClick={log} disabled={pending || needsFixing.length > 0 || lines.length === 0} className={primaryButton}>
          Log it
        </button>
      </div>
    </div>
  );
}
