import { kcalToKj, kjToKcal, type EnergyUnit } from './energy';
import { fibreProblem } from './fibre';

export type MacroFigures = { kcal: number; proteinG: number; carbsG: number; fatG: number };
/** A food's or a dish's own figures. `fibreG` null: not known. */
export type Figures = MacroFigures & { fibreG: number | null };
export type Per100g = Figures;
/** A total: the fibre known, and the calories of the food whose fibre is not known. */
export type Nutrition = MacroFigures & { fibreG: number; fibreUnknownKcal: number };

export const ZERO: Nutrition = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: 0, fibreUnknownKcal: 0 };

function scale(n: Nutrition, factor: number): Nutrition {
  return {
    kcal: n.kcal * factor,
    proteinG: n.proteinG * factor,
    carbsG: n.carbsG * factor,
    fatG: n.fatG * factor,
    fibreG: n.fibreG * factor,
    fibreUnknownKcal: n.fibreUnknownKcal * factor,
  };
}

export function forGrams(per100: Per100g, grams: number): Nutrition {
  const { fibreG } = per100;
  return scale({ ...per100, fibreG: fibreG ?? 0, fibreUnknownKcal: fibreG === null ? per100.kcal : 0 }, grams / 100);
}

export function addUp(items: Nutrition[]): Nutrition {
  return items.reduce<Nutrition>(
    (sum, n) => ({
      kcal: sum.kcal + n.kcal,
      proteinG: sum.proteinG + n.proteinG,
      carbsG: sum.carbsG + n.carbsG,
      fatG: sum.fatG + n.fatG,
      fibreG: sum.fibreG + n.fibreG,
      fibreUnknownKcal: sum.fibreUnknownKcal + n.fibreUnknownKcal,
    }),
    ZERO,
  );
}

export function divide(n: Nutrition, by: number): Nutrition {
  return scale(n, 1 / by);
}

export function times(n: Nutrition, by: number): Nutrition {
  return scale(n, by);
}

export function normaliseName(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.,;:]+$/, '').trim();
}

/** Per 100 g limits. Real foods reach 0 kcal (salt, water) and about 902 kcal (lard); rounding can push macros slightly past 100 g. */
export const MAX_KCAL_PER_100G = 950;
export const MAX_MACRO_G = 100;
export const MAX_MACROS_TOTAL_G = 102;

export function per100gProblem(p: MacroFigures): string | null {
  if (!(Number.isFinite(p.kcal) && p.kcal >= 0)) return 'Calories per 100 g cannot be negative.';
  if (p.kcal > MAX_KCAL_PER_100G) return `Calories per 100 g cannot be more than ${MAX_KCAL_PER_100G}.`;
  const macros: [string, number][] = [
    ['Protein', p.proteinG],
    ['Carbs', p.carbsG],
    ['Fat', p.fatG],
  ];
  for (const [label, g] of macros) {
    if (!(Number.isFinite(g) && g >= 0 && g <= MAX_MACRO_G)) {
      return `${label} per 100 g must be between 0 and ${MAX_MACRO_G} g.`;
    }
  }
  if (p.proteinG + p.carbsG + p.fatG > MAX_MACROS_TOTAL_G) {
    return `Protein, carbs and fat together cannot be more than ${MAX_MACROS_TOTAL_G} g per 100 g.`;
  }
  return null;
}

/** True when the energy disagrees with the macros: kcal against 4 x protein + 4 x carbs + 9 x fat is outside 0.6 to 1.6, with both above 40. It catches kJ typed or read as kcal. */
export function energyMismatch(p: MacroFigures): boolean {
  const macroKcal = 4 * p.proteinG + 4 * p.carbsG + 9 * p.fatG;
  const ratio = macroKcal > 0 ? p.kcal / macroKcal : 1;
  return p.kcal > 40 && macroKcal > 40 && (ratio < 0.6 || ratio > 1.6);
}

/** A label's figures as typed: energy per 100 g in the owner's unit, macros in grams. */
export type LabelFigures = {
  value: number;
  unit: EnergyUnit;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Null: the box was empty. Left out: the form had no fibre box. */
  fibreG?: number | null;
};

/** The kcal limit in kJ, rounded down so a value at it never passes the kcal limit. */
export const MAX_KJ_PER_100G = Math.floor(kcalToKj(MAX_KCAL_PER_100G));

/** What is wrong with a label's energy, named in the unit the owner typed, or null. */
export function labelEnergyProblem(value: number, unit: EnergyUnit): string | null {
  const kcal = unit === 'kj' ? kjToKcal(value) : value;
  if (Number.isFinite(value) && value >= 0 && kcal <= MAX_KCAL_PER_100G) return null;
  return unit === 'kj'
    ? `Enter energy from 0 up to ${MAX_KJ_PER_100G.toLocaleString('en-US')} kJ per 100 g.`
    : `Enter energy from 0 up to ${MAX_KCAL_PER_100G} kcal per 100 g.`;
}

/** What is wrong with a label's figures, with energy in the owner's unit, or null. */
export function labelProblem(f: LabelFigures): string | null {
  const kcal = f.unit === 'kj' ? kjToKcal(f.value) : f.value;
  return (
    labelEnergyProblem(f.value, f.unit) ??
    per100gProblem({ kcal, proteinG: f.proteinG, carbsG: f.carbsG, fatG: f.fatG }) ??
    fibreProblem(f.fibreG)
  );
}
