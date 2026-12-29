'use client';

import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import type { NutritionSource } from '@/db/schema';
import { formatEnergy, kcalToKj, type EnergyUnit } from '@/domain/energy';
import { MAX_KCAL_PER_100G, normaliseName, type Per100g } from '@/domain/nutrition';
import { numberOrNull, typedNumber } from '@/domain/typed-number';
import type { FoodChoice, LabelInput, MatchChoice } from '@/server/ingredients';
import type { EntryState } from '../entry-state';
import { MoreDetail } from '../more-detail';
import { EnergyText } from '../energy-text';
import { TrashIcon } from '../icons';
import { dangerButton, errorText, fieldLabel, input, noteText, panel, primaryButton, secondaryButton } from '../ui';

const SOURCE_BADGE: Record<NutritionSource, string> = { usda: 'USDA', estimate: 'estimate', label: 'label', product: 'product' };

type Outcome = EntryState | void;

/** What to call a line: its name, or its original text when the parser could not name it. */
export function labelOf(line: { name: string; text: string }): string {
  return normaliseName(line.name) ? line.name : line.text;
}

/** What a row shows, whatever screen it comes from. A null grams or source shows `needs fixing`. */
export type DisplayLine = {
  key: string;
  text: string;
  name: string;
  grams: number | null;
  /** No amount was typed, so `grams` is a typical serving. */
  amountGuessed?: boolean;
  kcal: number | null;
  source: NutritionSource | null;
  /** The food's figures per 100 g, which start the label form. Null until the line has a food. */
  per100g: Per100g | null;
};

type LabelFields = { value: string; proteinG: string; carbsG: string; fatG: string; fibreG: string };

/**
 * What the label form starts with: the food's own per 100 g figures, rounded the way a packet
 * prints them. Energy stays under the limit, so saving them unchanged never fails. Fibre that is
 * not known starts empty.
 */
export function labelStart(p: Per100g | null, unit: EnergyUnit): LabelFields {
  if (!p) return { value: '', proteinG: '', carbsG: '', fatG: '', fibreG: '' };
  const energy = unit === 'kj' ? Math.min(Math.round(kcalToKj(p.kcal)), Math.floor(kcalToKj(MAX_KCAL_PER_100G))) : Math.round(p.kcal);
  const grams = (g: number) => String(Math.round(g * 10) / 10);
  return {
    value: String(energy),
    proteinG: grams(p.proteinG),
    carbsG: grams(p.carbsG),
    fatG: grams(p.fatG),
    fibreG: p.fibreG === null ? '' : grams(p.fibreG),
  };
}

const FROM: Record<NutritionSource, string> = {
  usda: 'These are the USDA values.',
  estimate: 'These are estimated values.',
  label: 'These are the label values you saved.',
  product: 'These are the values from the linked product.',
};

export type LineHandlers = {
  onGrams(key: string, grams: number): Promise<Outcome>;
  onMatch(key: string, choice: MatchChoice): Promise<Outcome>;
  onLabel(key: string, input: LabelInput): Promise<Outcome>;
  onRemove(key: string): Promise<Outcome>;
  search(query: string): Promise<FoodChoice[]>;
};

export type LineFixProps = {
  line: { name: string; grams: number | null; source: NutritionSource | null; per100g: Per100g | null };
  unit: EnergyUnit;
  onGrams(g: number): Promise<Outcome>;
  onMatch(choice: MatchChoice): Promise<Outcome>;
  onLabel(input: LabelInput): Promise<Outcome>;
  onRemove(): Promise<Outcome>;
  search(query: string): Promise<FoodChoice[]>;
};

function Badge({ source }: { source: NutritionSource | null }) {
  const fixing = source === null;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-bold ${
        fixing ? 'bg-coral-soft text-coral-ink' : source === 'estimate' ? 'bg-sunken text-muted' : 'bg-mint-soft text-mint-ink'
      }`}
    >
      {fixing ? 'needs fixing' : SOURCE_BADGE[source]}
    </span>
  );
}

const num = typedNumber;

/** Fixes one line: its amount, which food it is, label values, or removing it. */
export function LineFixPanel({ line, unit, onGrams, onMatch, onLabel, onRemove, search: searchFoods }: LineFixProps) {
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [found, setFound] = useState<FoodChoice[] | null>(null);
  const [query, setQuery] = useState(line.name);
  const kj = unit === 'kj';
  const start = labelStart(line.per100g, unit);

  /** Runs a change and shows whatever the server says is wrong. */
  const run = (change: () => Promise<Outcome>) =>
    startTransition(async () => {
      const result = await change();
      setErrors(result ? result.errors : {});
    });
  const error = (name: string): ReactNode =>
    errors[name] && (
      <span role="alert" className={errorText}>
        {errors[name]}
      </span>
    );
  const submit = (e: FormEvent<HTMLFormElement>, change: (data: FormData) => Promise<Outcome>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    run(() => change(data));
  };
  const text = (data: FormData, name: string) => String(data.get(name) ?? '');

  const search = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    startTransition(async () => setFound(await searchFoods(query)));
  };

  return (
    <div className="mx-2 mb-3 flex flex-col gap-4 rounded-2xl p-4 ring-[1.5px] ring-line" aria-busy={pending}>
      {errors.form && (
        <p role="alert" className={errorText}>
          {errors.form}
        </p>
      )}
      <form
        onSubmit={(e) => submit(e, (d) => onGrams(num(text(d, 'grams'))))}
        aria-label={`Amount of ${line.name}`}
        className="flex flex-col gap-2"
      >
        <label className={fieldLabel}>
          Amount (g)
          <input
            name="grams"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={line.grams ?? ''}
            aria-invalid={errors.grams ? true : undefined}
            className={input}
          />
          {error('grams')}
        </label>
        <button type="submit" disabled={pending} className={secondaryButton}>
          Save amount
        </button>
      </form>

      <MoreDetail summary="Match" open={found !== null}>
        <form onSubmit={search} aria-label={`Find ${line.name}`} className="flex flex-col gap-2">
          <label className={fieldLabel}>
            Search foods
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              enterKeyHint="search"
              className={input}
            />
          </label>
          <button type="submit" disabled={pending} className={secondaryButton}>
            Search
          </button>
        </form>
        {found !== null && found.length === 0 && <p className={noteText}>Nothing found. Try another word.</p>}
        {found !== null && found.length > 0 && (
          <ul aria-label="Matches" className="flex flex-col">
            {found.map((c) => (
              <li key={c.kind === 'saved' ? c.id : c.fdcId} className="border-t border-line first:border-t-0">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => onMatch(c.kind === 'saved' ? { kind: 'saved', id: c.id } : { kind: 'usda', fdcId: c.fdcId }))}
                  className="flex min-h-14 w-full flex-col items-start justify-center gap-0.5 py-1 text-left hover:bg-ground"
                >
                  <span className="text-[0.9375rem] leading-5 font-bold">{c.name}</span>
                  <span className="text-xs font-semibold text-muted">
                    {c.kind === 'saved' ? 'saved' : 'USDA'} · {formatEnergy(c.per100g.kcal, unit)} per 100 g
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </MoreDetail>

      <MoreDetail summary="Label values" open={Boolean(errors.value || errors.proteinG || errors.carbsG || errors.fatG || errors.fibreG)}>
        <form
          onSubmit={(e) =>
            submit(e, (d) =>
              onLabel({
                value: num(text(d, 'value')),
                unit,
                proteinG: num(text(d, 'proteinG')),
                carbsG: num(text(d, 'carbsG')),
                fatG: num(text(d, 'fatG')),
                fibreG: numberOrNull(text(d, 'fibreG')),
              }),
            )
          }
          aria-label={`Label values for ${line.name}`}
          className="flex flex-col gap-3"
        >
          <p className={noteText}>
            {line.per100g && line.source ? `${FROM[line.source]} Change them to match the per 100 g column on the packet.` : 'Copy the per 100 g column from the packet.'}
          </p>
          <label className={fieldLabel}>
            Energy per 100 g ({kj ? 'kJ' : 'kcal'})
            <input name="value" type="text" inputMode="decimal" autoComplete="off" defaultValue={start.value} aria-invalid={errors.value ? true : undefined} className={input} />
            {error('value')}
          </label>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['proteinG', 'Protein (g)'],
                ['carbsG', 'Carbs (g)'],
                ['fatG', 'Fat (g)'],
                ['fibreG', 'Fibre (g)'],
              ] as const
            ).map(([name, label]) => (
              <label key={name} className={fieldLabel}>
                {label}
                <input name={name} type="text" inputMode="decimal" autoComplete="off" defaultValue={start[name]} aria-invalid={errors[name] ? true : undefined} className={input} />
                {error(name)}
              </label>
            ))}
          </div>
          <button type="submit" disabled={pending} className={primaryButton}>
            Save label values
          </button>
        </form>
      </MoreDetail>

      <button type="button" disabled={pending} onClick={() => run(onRemove)} className={`${dangerButton} self-center`}>
        <TrashIcon size={18} />
        Remove {line.name}
      </button>
    </div>
  );
}

function LineRow({ line, unit, handlers }: { line: DisplayLine; unit: EnergyUnit; handlers: LineHandlers }) {
  const [open, setOpen] = useState(false);
  const source = line.grams === null ? null : line.source;
  const name = labelOf(line);
  // Any change that works closes the panel; a problem keeps it open with the message.
  const closing = async (change: Promise<Outcome>): Promise<Outcome> => {
    const result = await change;
    if (!result || Object.keys(result.errors).length === 0) setOpen(false);
    return result;
  };
  return (
    <li className="border-t border-line first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 text-left transition-colors hover:bg-ground"
      >
        <span className="w-14 shrink-0 text-sm font-bold">{line.grams === null ? 'No amount' : `${line.amountGuessed ? 'about ' : ''}${line.grams} g`}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] leading-5 font-bold">{name}</span>
          <Badge source={source} />
        </span>
        <span className="shrink-0 text-right text-[0.9375rem] font-bold">
          {line.kcal !== null && <EnergyText kcal={line.kcal} unit={unit} />}
        </span>
      </button>
      {open && (
        <LineFixPanel
          line={{ name, grams: line.grams, source, per100g: source === null ? null : line.per100g }}
          unit={unit}
          onGrams={(g) => closing(handlers.onGrams(line.key, g))}
          onMatch={(choice) => closing(handlers.onMatch(line.key, choice))}
          onLabel={(labelInput) => closing(handlers.onLabel(line.key, labelInput))}
          onRemove={() => closing(handlers.onRemove(line.key))}
          search={handlers.search}
        />
      )}
    </li>
  );
}

const EMPTY_LINES = 'No ingredients left. Edit the meal to add some.';

export function LineList({
  lines,
  unit,
  emptyText = EMPTY_LINES,
  ...handlers
}: { lines: DisplayLine[]; unit: EnergyUnit; emptyText?: string } & LineHandlers) {
  if (lines.length === 0) {
    return <p className={`${panel} px-5 py-4 ${noteText}`}>{emptyText}</p>;
  }
  return (
    <ul aria-label="Ingredients" className={`${panel} px-5 py-1`}>
      {lines.map((line) => (
        <LineRow key={line.key} line={line} unit={unit} handlers={handlers} />
      ))}
    </ul>
  );
}
