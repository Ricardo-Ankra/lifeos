'use client';

import { useState } from 'react';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { fieldLabel, input, noteText } from './ui';

export type RecipeOption = { id: string; name: string; perPortionKcal: number; hasEstimate: boolean };

/** Past this many meals, a filter field narrows the list by name. */
const FILTER_AFTER = 8;

/**
 * Picks a saved meal. The list comes most recently logged first, and the first one is chosen
 * unless the owner picks another. Each option shows its energy per portion.
 */
export function MealPicker({
  recipes,
  unit,
  initialId,
}: {
  recipes: RecipeOption[];
  unit: EnergyUnit;
  /** What the owner had picked when a log failed; otherwise the first meal is chosen. */
  initialId?: string;
}) {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(initialId || null);
  const q = query.trim().toLowerCase();
  const shown = q ? recipes.filter((r) => r.name.toLowerCase().includes(q)) : recipes;
  const selected = shown.some((r) => r.id === chosen) ? chosen : (shown[0]?.id ?? '');

  return (
    <>
      {recipes.length > FILTER_AFTER && (
        <label className={fieldLabel}>
          Find a meal
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            // Enter here narrows the list; it must not log the meal.
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
            placeholder="Part of the name"
            autoComplete="off"
            enterKeyHint="done"
            className={input}
          />
        </label>
      )}
      <label className={fieldLabel}>
        Meal
        <select name="recipeId" value={selected ?? ''} onChange={(e) => setChosen(e.target.value)} className={input}>
          {shown.map((r) => (
            <option key={r.id} value={r.id}>
              {`${r.name} · ${formatEnergy(r.perPortionKcal, unit)} per portion`}
            </option>
          ))}
        </select>
      </label>
      {shown.length === 0 && <p className={noteText}>No meal matches “{query.trim()}”.</p>}
    </>
  );
}
