'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { updateFoodLinesAction, type LinesResult } from '@/app/(app)/today/actions';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { addUp, forGrams } from '@/domain/nutrition';
import { typedNumber } from '@/domain/typed-number';
import type { EntryLine } from '@/server/food-log';
import { attempt, TRY_AGAIN } from './attempt';
import { CloseIcon } from './icons';
import { fibreText } from './macro-text';
import { MoreDetail } from './more-detail';
import { errorText, fieldLabel, input, noteText, primaryButton } from './ui';

type Row = EntryLine & { text: string };

const gramsText = (g: number) => String(Math.round(g * 10) / 10);
const usable = (g: number) => (Number.isFinite(g) && g > 0 ? g : 0);
const roundG = (g: number) => `${Math.round(g)} g`;

/**
 * Edits a worked-out entry by its foods: change any amount, or take a food out, and the total
 * is worked out again from each food's figures per 100 g.
 */
export function FoodLinesForm({
  entry,
  unit,
  onDone,
}: {
  entry: { id: string; name: string; day: string; lines: EntryLine[] };
  unit: EnergyUnit;
  onDone: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => entry.lines.map((l) => ({ ...l, text: gramsText(l.grams) })));
  const [name, setName] = useState(entry.name);
  const [day, setDay] = useState(entry.day);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const total = addUp(rows.map((r) => forGrams(r.per100g, usable(typedNumber(r.text)))));

  const setText = (id: string, text: string) => setRows((now) => now.map((r) => (r.id === id ? { ...r, text } : r)));
  const remove = (id: string) => setRows((now) => now.filter((r) => r.id !== id));

  const save = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      const result = await attempt<LinesResult>(
        () => updateFoodLinesAction({ id: entry.id, name, day, lines: rows.map((r) => ({ id: r.id, grams: typedNumber(r.text) })) }),
        { errors: { form: TRY_AGAIN } },
      );
      if ('errors' in result) {
        setErrors(result.errors);
        return;
      }
      onDone();
    });
  };

  return (
    <form onSubmit={save} aria-label={`Edit ${entry.name}`} noValidate className="flex flex-col gap-4">
      {errors.form && (
        <p role="alert" className={errorText}>
          {errors.form}
        </p>
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="pb-1 text-sm font-semibold text-muted">Amounts</legend>
        <ul className="flex flex-col">
          {rows.map((r) => {
            const error = errors[`grams-${r.id}`];
            const eaten = forGrams(r.per100g, usable(typedNumber(r.text)));
            return (
              <li key={r.id} className="flex flex-col gap-1 border-t border-line py-2 first:border-t-0">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.9375rem] leading-5 font-bold">{r.name}</p>
                    <p className="text-xs leading-4 font-semibold text-muted">
                      {formatEnergy(eaten.kcal, unit)}
                      {r.amountGuessed && r.text === gramsText(r.grams) ? ' · amount guessed' : ''}
                    </p>
                  </div>
                  <label className="relative w-24 shrink-0">
                    <span className="sr-only">Grams of {r.name}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={r.text}
                      onChange={(e) => setText(r.id, e.target.value)}
                      aria-invalid={error ? true : undefined}
                      className={`${input} pr-8 text-right`}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm font-semibold text-muted"
                    >
                      g
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => remove(r.id)}
                    disabled={rows.length === 1}
                    aria-label={`Remove ${r.name}`}
                    className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink disabled:invisible"
                  >
                    <CloseIcon size={18} />
                  </button>
                </div>
                {error && (
                  <span role="alert" className={errorText}>
                    {error}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>
      <p aria-live="polite" className="flex items-baseline justify-between gap-3 rounded-2xl bg-sunken px-4 py-3">
        <span className="text-sm font-bold">Total {formatEnergy(total.kcal, unit)}</span>
        <span className="text-xs font-semibold text-muted">
          P {roundG(total.proteinG)} · C {roundG(total.carbsG)} · F {roundG(total.fatG)} · {fibreText(total)}
        </span>
      </p>
      <label className={fieldLabel}>
        Name
        <input
          type="text"
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={errors.name ? true : undefined}
          className={input}
        />
        {errors.name && (
          <span role="alert" className={errorText}>
            {errors.name}
          </span>
        )}
      </label>
      <MoreDetail summary="Another day" open={Boolean(errors.day)}>
        <label className={fieldLabel}>
          Day
          <input
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            aria-invalid={errors.day ? true : undefined}
            className={input}
          />
          {errors.day && (
            <span role="alert" className={errorText}>
              {errors.day}
            </span>
          )}
        </label>
      </MoreDetail>
      {rows.length < entry.lines.length && <p className={noteText}>Foods you take out are removed when you save.</p>}
      <button type="submit" disabled={pending} className={`${primaryButton} w-full`}>
        {pending ? 'Saving' : 'Save'}
      </button>
    </form>
  );
}
