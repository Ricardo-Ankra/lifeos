'use client';

import { useId, type ReactNode } from 'react';
import { dishEffect, effectText } from '@/domain/eating-out';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import type { GoalKind } from '@/domain/goal';
import type { Nutrition } from '@/domain/nutrition';
import { errorText, noteText, primaryButton } from '../ui';

/**
 * One restaurant dish: its figure, what it does to today, and Log it. Every restaurant figure
 * is an estimate, so the badge always shows. `children` holds what sits under the buttons.
 */
export function DishCard({
  name,
  comesWith,
  figure,
  leftKcal,
  minimumGapKcal,
  kind,
  unit,
  onLog,
  pending,
  error = null,
  children,
}: {
  name: string;
  comesWith: string | null;
  figure: Nutrition;
  /** The room against the goal intake. */
  leftKcal: number;
  /** How far the minimum sits above the goal intake, or 0. */
  minimumGapKcal: number;
  kind: GoalKind;
  unit: EnergyUnit;
  onLog: () => void;
  /** True while any dish is being logged, so no second one can start. */
  pending: boolean;
  error?: string | null;
  children?: ReactNode;
}) {
  const titleId = useId();
  const effect = dishEffect(leftKcal, figure.kcal, minimumGapKcal);
  return (
    <li aria-labelledby={titleId} className="flex flex-col gap-2 border-t border-line py-4 first:border-t-0 first:pt-2">
      <div>
        <h4 id={titleId} className="text-[0.9375rem] leading-5 font-bold">
          {name}
        </h4>
        {comesWith && <p className={noteText}>{comesWith}</p>}
      </div>
      <p className="text-sm leading-5 font-semibold">
        {formatEnergy(figure.kcal, unit)} · {Math.round(figure.proteinG)} g protein
        <span className="ml-2 rounded-full bg-sunken px-2 py-0.5 text-xs font-bold text-muted">estimate</span>
      </p>
      <p className={`text-sm leading-5 font-semibold ${effect.kind === 'left' ? 'text-muted' : 'text-coral-ink'}`}>
        {effectText(effect, unit, kind)}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={onLog} className={primaryButton}>
          Log it
        </button>
      </div>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
      {children}
    </li>
  );
}
