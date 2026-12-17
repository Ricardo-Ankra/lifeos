'use client';

import {
  labelLineAction,
  matchLineAction,
  removeLineAction,
  searchFoodsAction,
  setLineGramsAction,
} from '@/app/(app)/meals/actions';
import type { EnergyUnit } from '@/domain/energy';
import type { LineView } from '@/server/recipes';
import { LineList, type DisplayLine } from './line-list';

/** A saved meal's lines, wired to the meals server actions. */
export function RecipeLines({ lines, unit }: { lines: LineView[]; unit: EnergyUnit }) {
  const display: DisplayLine[] = lines.map((l) => ({
    key: l.id,
    text: l.sourceText,
    name: l.name,
    grams: l.grams,
    kcal: l.nutrition ? l.nutrition.kcal : null,
    source: l.nutrition ? (l.ingredient?.source ?? null) : null,
    per100g: l.ingredient?.per100g ?? null,
  }));
  return (
    <LineList
      lines={display}
      unit={unit}
      onGrams={setLineGramsAction}
      onMatch={matchLineAction}
      onLabel={labelLineAction}
      onRemove={removeLineAction}
      search={searchFoodsAction}
    />
  );
}
