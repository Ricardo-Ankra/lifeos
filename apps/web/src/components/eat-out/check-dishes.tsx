'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { checkDishesAction, type CheckAnswer } from '@/app/(app)/eat-out/actions';
import { dishNote, lighterFigure } from '@/domain/dish-figures';
import type { CheckRow, RestaurantView } from '@/domain/eating-out';
import type { GoalKind } from '@/domain/goal';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import type { DishRef, RestaurantRef } from '@/server/eat-out/dishes';
import type { LogDishInput } from '@/server/eat-out/log-dish';
import { AI_DOWN } from '@/server/eat-out/messages';
import { errorText, fieldLabel, input, noteText, panel, primaryButton, secondaryButton, sectionTitle } from '../ui';
import { DishCard } from './dish-card';
import { DishMore, type SavedFigure } from './dish-more';

export type Lighter = NonNullable<LogDishInput['lighter']>;
/** Logs a dish, or its lighter version, for the screen. `key` says where an error shows. */
export type LogFn = (key: string, dish: DishRef, lighter: Lighter | null) => void;

const CHECKING = 'Checking the dishes. This takes a few seconds.';

/** A row's key: the check it came from and its place, so a new check starts every row afresh. */
const checkKey = (check: number, i: number) => `check:${check}:${i}`;

/**
 * "Check what you're considering": up to five typed dishes, each with its figure, what it does
 * to today and a lighter way to order it. A row matched to a saved dish always shows that dish
 * as it is now, so a correction shows here and in the menu alike.
 */
export function CheckDishes({
  restaurant,
  where,
  unit,
  leftKcal,
  minimumGapKcal,
  kind,
  online,
  logging,
  onLog,
  logError,
  onCheck,
  menuRound,
}: {
  restaurant: RestaurantView;
  where: RestaurantRef;
  unit: EnergyUnit;
  leftKcal: number;
  /** How far the minimum sits above the goal intake, or 0. */
  minimumGapKcal: number;
  kind: GoalKind;
  online: boolean;
  /** True while any dish is being logged. */
  logging: boolean;
  onLog: LogFn;
  logError: (key: string) => string | null;
  /** Called as a check starts, so an error from the last rows does not follow the new ones. */
  onCheck: () => void;
  /** Goes up each time the menu is read again. */
  menuRound: number;
}) {
  const router = useRouter();
  const titleId = useId();
  const fieldId = useId();
  const errorId = useId();
  const [text, setText] = useState('');
  const [rows, setRows] = useState<CheckRow[]>([]);
  const [missed, setMissed] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [checkedRound, setCheckedRound] = useState(menuRound);
  /** Counts the checks answered, so rows from an earlier check keep none of their state. */
  const [checks, setChecks] = useState(0);

  // A new menu replaces the dishes the rows were matched to, so the rows go; what was typed stays.
  if (checkedRound !== menuRound) {
    setCheckedRound(menuRound);
    setRows([]);
    setMissed([]);
    setError(null);
  }

  const check = (e: FormEvent) => {
    e.preventDefault();
    onCheck();
    start(async () => {
      let result: CheckAnswer;
      try {
        result = await checkDishesAction(where, text);
      } catch {
        result = { error: AI_DOWN };
      }
      if ('error' in result) {
        // What was typed, and the rows from the last check, stay.
        setError(result.error);
        return;
      }
      setError(null);
      setChecks((n) => n + 1);
      setRows(result.rows);
      setMissed(result.missed);
    });
  };

  /** A typed dish that is saved by a correction becomes that saved dish. */
  const saved = (i: number, figure: SavedFigure) => {
    setRows((current) => current.map((row, j) => (j === i ? { ...row, dishId: figure.dishId } : row)));
    if (restaurant.id === null) router.replace(`/eat-out?r=${encodeURIComponent(figure.restaurantId)}`);
  };

  return (
    <section aria-labelledby={titleId} className={`${panel} flex flex-col gap-3 px-5 pt-4 pb-4`}>
      <h3 id={titleId} className={sectionTitle}>
        Check what you&apos;re considering
      </h3>
      <form aria-label="Check dishes" onSubmit={check} noValidate className="flex flex-col gap-2">
        <label htmlFor={fieldId} className={fieldLabel}>
          Up to five dishes, separated by commas
        </label>
        <textarea
          id={fieldId}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`${input} resize-none py-3 leading-6`}
        />
        {error && (
          <p id={errorId} role="alert" className={errorText}>
            {error}
          </p>
        )}
        <button type="submit" disabled={pending || !online} className={`${primaryButton} self-start`}>
          Check
        </button>
      </form>
      {pending && (
        <p role="status" className={noteText}>
          {CHECKING}
        </p>
      )}

      {rows.length > 0 && (
        <ul aria-label="Checked dishes">
          {rows.map((row, i) => {
            const current = row.dishId === null ? undefined : restaurant.dishes.find((d) => d.id === row.dishId);
            const name = current?.name ?? row.dish.name;
            const figure = current?.figure ?? row.dish.figure;
            const ref: DishRef = row.dishId === null ? { checked: row.dish } : { dishId: row.dishId };
            const lighter = row.lighter;
            const less = lighter ? lighterFigure(figure, lighter.saves) : null;
            const key = checkKey(checks, i);
            return (
              <DishCard
                key={key}
                name={name}
                comesWith={current ? current.comesWith : row.dish.comesWith}
                figure={figure}
                leftKcal={leftKcal}
                minimumGapKcal={minimumGapKcal}
                kind={kind}
                unit={unit}
                onLog={() => onLog(key, ref, null)}
                pending={logging || !online}
                error={logError(key)}
              >
                {lighter && less && (
                  <div className="flex flex-col gap-2 rounded-2xl bg-sunken p-3">
                    <p className="text-sm leading-5 font-semibold">
                      {`Lighter: ${lighter.change}, about ${formatEnergy(less.kcal, unit)}`}
                    </p>
                    <button
                      type="button"
                      disabled={logging || !online}
                      onClick={() => onLog(key, ref, lighter)}
                      className={`${secondaryButton} self-start`}
                    >
                      Log this instead
                    </button>
                  </div>
                )}
                <DishMore
                  name={name}
                  where={where}
                  dish={ref}
                  figure={figure}
                  rejectedKcal={current?.rejectedKcal ?? null}
                  note={dishNote(restaurant.name, current?.basis ?? 'estimate', current?.sourceUrl ?? null)}
                  sourceUrl={current?.sourceUrl ?? null}
                  unit={unit}
                  online={online}
                  onSaved={(figureSaved) => saved(i, figureSaved)}
                />
              </DishCard>
            );
          })}
        </ul>
      )}
      {missed.map((t, i) => (
        <p key={`${i}:${t}`} className={noteText}>
          {`Couldn't work out ${t}. Try typing it another way.`}
        </p>
      ))}
    </section>
  );
}
