import type { MacroKey } from '@/domain/macros';

export const MACRO_LABELS: Record<MacroKey, string> = { proteinG: 'Protein', fatG: 'Fat', carbsG: 'Carbs' };

/** One macro's line in the Macros panel: grams eaten against the target, and what is left or over. */
export function macroRow(key: MacroKey, eaten: number, target: number) {
  const e = Math.round(eaten);
  const t = Math.round(target);
  const over = e > t;
  return {
    label: MACRO_LABELS[key],
    figure: `${e} / ${t} g`,
    end: over ? `${e - t} g over` : `${t - e} g left`,
    over,
    // Going over on protein is no harm; over on fat or carbs is.
    overIsBad: over && key !== 'proteinG',
    fill: target > 0 ? Math.min(1, eaten / target) : 0,
  };
}
