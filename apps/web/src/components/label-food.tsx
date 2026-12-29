'use client';

import { useState, useTransition, type ReactNode } from 'react';
import { saveScannedFoodAction } from '@/app/(app)/meals/foods/actions';
import { logLabelAction } from '@/app/(app)/today/actions';
import { formatEnergy, kjToKcal, type EnergyUnit } from '@/domain/energy';
import { forGrams, labelProblem, type Per100g } from '@/domain/nutrition';
import { numberOrNull, typedNumber } from '@/domain/typed-number';
import type { LabelDraft } from '@/server/photo';
import { attempt, TRY_AGAIN } from './attempt';
import type { EntryState, LoggedEntry } from './entry-state';
import { fibreText } from './macro-text';
import { labelStart } from './meals/line-list';
import { MoreDetail } from './more-detail';
import { errorText, fieldLabel, input, noteText, panel, primaryButton, secondaryButton } from './ui';

const MAX_GRAMS = 5000;
const MIN_SERVINGS = 0.1;
const MAX_SERVINGS = 20;
const CHECK_FIGURES = 'Check these figures against the label.';
const GRAMS_RANGE = 'Enter an amount above 0, up to 5,000 g.';
const SERVINGS_RANGE = `Choose ${MIN_SERVINGS} to ${MAX_SERVINGS} servings.`;

const num = typedNumber;

/** A serving size from the server counts only when it is a real, positive number. */
const validServing = (g: number | null): g is number => typeof g === 'number' && Number.isFinite(g) && g > 0;

export type LogMode = { kind: 'log'; day: string; onDone(entry: LoggedEntry | undefined): void; onChange(): void };
export type SaveMode = { kind: 'save'; onSaved(id: string): void; onCancel(): void };

/**
 * The label screen: the figures read from a label. In log mode, then how much was eaten, by servings or grams.
 * In save mode, then the serving size and name, and the food is saved to My foods.
 */
export function LabelFood({ draft, unit, mode }: { draft: LabelDraft; unit: EnergyUnit; mode: LogMode | SaveMode }) {
  const start = labelStart(draft.per100g, unit);
  const servingG = validServing(draft.servingG) ? draft.servingG : null;
  const [name, setName] = useState(draft.name);
  const [value, setValue] = useState(start.value);
  const [proteinG, setProteinG] = useState(start.proteinG);
  const [carbsG, setCarbsG] = useState(start.carbsG);
  const [fatG, setFatG] = useState(start.fatG);
  const [fibreG, setFibreG] = useState(start.fibreG);
  const [edited, setEdited] = useState(false);
  const [servings, setServings] = useState('1');
  const [gramsText, setGramsText] = useState('');
  const [savedServingG, setSavedServingG] = useState(servingG === null ? '' : String(servingG));
  const [servingName, setServingName] = useState(draft.servingName ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const kj = unit === 'kj';

  const energy = num(value);
  const label = { value: energy, unit, proteinG: num(proteinG), carbsG: num(carbsG), fatG: num(fatG), fibreG: numberOrNull(fibreG) };
  const per100g: Per100g = {
    kcal: kj ? kjToKcal(energy) : energy,
    proteinG: label.proteinG,
    carbsG: label.carbsG,
    fatG: label.fatG,
    fibreG: label.fibreG,
  };
  // Named in the owner's unit, so a kJ owner is never told a limit in kcal.
  const problem = labelProblem(label);
  const figuresOk = problem === null;
  // Fibre may stay blank, so it never counts here.
  const filled = [energy, label.proteinG, label.carbsG, label.fatG].every(Number.isFinite);

  // Grams, when filled, override servings.
  let grams = Number.NaN;
  if (gramsText.trim() !== '') grams = num(gramsText);
  else if (servingG !== null) grams = num(servings) * servingG;
  const gramsOk = Number.isFinite(grams) && grams > 0 && grams <= MAX_GRAMS;
  const servingsBad = gramsText.trim() === '' && servingG !== null && !(num(servings) >= MIN_SERVINGS && num(servings) <= MAX_SERVINGS);
  const gramsBad = gramsText.trim() !== '' && !gramsOk;
  const servingsShown = gramsText.trim() === '' && servings.trim() !== '';
  const amountOk = gramsOk && !servingsBad;
  const total = figuresOk && amountOk ? forGrams(per100g, grams) : null;
  const canLog = figuresOk && amountOk && name.trim() !== '';
  const open = draft.per100g === null || draft.needsCheck;
  // The check message stays until the owner has edited the figures into a valid state.
  const showCheck = open && (!edited || !figuresOk);

  const error = (key: string): ReactNode =>
    errors[key] && (
      <span role="alert" className={errorText}>
        {errors[key]}
      </span>
    );

  const log = (m: LogMode) => {
    startTransition(async () => {
      const serving = { servingG, servingName: draft.servingName };
      const result: EntryState = await attempt(() => logLabelAction({ name, label, grams, day: m.day, serving }), {
        errors: { form: TRY_AGAIN },
        values: null,
        saved: 0,
      });
      if (Object.keys(result.errors).length > 0) {
        setErrors(result.errors);
        return;
      }
      setErrors({});
      m.onDone(result.logged);
    });
  };

  const save = (m: SaveMode) => {
    startTransition(async () => {
      const serving = { servingG: savedServingG.trim() === '' ? null : typedNumber(savedServingG), servingName };
      const result = await attempt(() => saveScannedFoodAction({ name, label, serving }), { errors: { form: TRY_AGAIN } });
      if ('errors' in result) {
        setErrors(result.errors);
        return;
      }
      setErrors({});
      m.onSaved(result.id);
    });
  };

  const figure = (key: string, text: string, set: (v: string) => void, caption: string) => (
    <label key={key} className={fieldLabel}>
      {caption}
      <input
        name={key}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setEdited(true);
          set(e.target.value);
        }}
        aria-invalid={errors[key] ? true : undefined}
        className={input}
      />
      {error(key)}
    </label>
  );

  return (
    <section aria-label="Label" className="flex flex-col gap-4">
      <div className={`${panel} flex flex-col gap-3 px-5 py-4`}>
        <label className={fieldLabel}>
          Name
          <input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            aria-invalid={errors.name ? true : undefined}
            className={input}
          />
          {error('name')}
        </label>
        <p className="flex flex-wrap items-center gap-x-2 text-sm font-bold">
          <span>per 100 g</span>
          {figuresOk ? (
            <span>
              {formatEnergy(per100g.kcal, unit)} · P {proteinG} · C {carbsG} · F {fatG} ·{' '}
              {label.fibreG === null ? 'Fibre not known' : `Fibre ${fibreG} g`}
            </span>
          ) : (
            <span className="text-muted">figures needed</span>
          )}
          <span className="rounded-full bg-mint-soft px-2 py-0.5 text-xs font-bold text-mint-ink">label</span>
        </p>
        <MoreDetail summary="Change figures" open={open}>
          {showCheck && <p className={errorText}>{CHECK_FIGURES}</p>}
          {figure('value', value, setValue, `Energy per 100 g (${kj ? 'kJ' : 'kcal'})`)}
          <div className="grid grid-cols-2 gap-2">
            {figure('proteinG', proteinG, setProteinG, 'Protein (g)')}
            {figure('carbsG', carbsG, setCarbsG, 'Carbs (g)')}
            {figure('fatG', fatG, setFatG, 'Fat (g)')}
            {figure('fibreG', fibreG, setFibreG, 'Fibre (g)')}
          </div>
          {filled && problem && (
            <p role="alert" className={errorText}>
              {problem}
            </p>
          )}
        </MoreDetail>
      </div>

      {mode.kind === 'log' ? (
      <div className="flex flex-col gap-3">
        {servingG !== null && (
          <div className="flex items-end gap-3">
            <label className={`${fieldLabel} flex-1`}>
              Servings
              <input
                name="servings"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={servings}
                onChange={(e) => setServings(e.target.value)}
                aria-invalid={servingsBad ? true : undefined}
                className={input}
              />
              {servingsBad && servingsShown && (
                <span role="alert" className={errorText}>
                  {SERVINGS_RANGE}
                </span>
              )}
            </label>
            <p className={`${noteText} pb-3`}>1 serving = {servingG} g</p>
          </div>
        )}
        <label className={fieldLabel}>
          or grams
          <input
            name="grams"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={gramsText}
            onChange={(e) => setGramsText(e.target.value)}
            aria-invalid={errors.grams || gramsBad ? true : undefined}
            className={input}
          />
          {gramsBad ? (
            <span role="alert" className={errorText}>
              {GRAMS_RANGE}
            </span>
          ) : (
            error('grams')
          )}
        </label>
        {error('day')}
        <p role="status" aria-label="Total" className="text-[0.9375rem] font-bold">
          {total
            ? `${formatEnergy(total.kcal, unit)} · P ${Math.round(total.proteinG)} g · C ${Math.round(total.carbsG)} g · F ${Math.round(total.fatG)} g · ${fibreText(total)}`
            : 'Enter the figures and an amount to see the total.'}
        </p>
      </div>
      ) : (
      <div className="flex flex-col gap-3">
        <label className={fieldLabel}>
          Serving size (g)
          <input
            name="servingG"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={savedServingG}
            onChange={(e) => setSavedServingG(e.target.value)}
            aria-invalid={errors.servingG ? true : undefined}
            className={input}
          />
          {error('servingG')}
        </label>
        <label className={fieldLabel}>
          Serving name
          <input
            name="servingName"
            maxLength={40}
            value={servingName}
            onChange={(e) => setServingName(e.target.value)}
            autoComplete="off"
            aria-invalid={errors.servingName ? true : undefined}
            className={input}
          />
          {error('servingName')}
        </label>
      </div>
      )}

      {errors.form && (
        <p role="alert" className={errorText}>
          {errors.form}
        </p>
      )}
      {mode.kind === 'log' ? (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={mode.onChange} disabled={pending} className={secondaryButton}>
            Change
          </button>
          <button type="button" onClick={() => log(mode)} disabled={pending || !canLog} className={primaryButton}>
            Log it
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={mode.onCancel} disabled={pending} className={secondaryButton}>
            Cancel
          </button>
          <button type="button" onClick={() => save(mode)} disabled={pending || !figuresOk || name.trim() === ''} className={primaryButton}>
            Save
          </button>
        </div>
      )}
    </section>
  );
}
