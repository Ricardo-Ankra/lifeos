export type Per100g = { kcal: number; proteinG: number; carbsG: number; fatG: number };
export type Nutrition = Per100g;

export const ZERO: Nutrition = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };

function scale(n: Nutrition, factor: number): Nutrition {
  return {
    kcal: n.kcal * factor,
    proteinG: n.proteinG * factor,
    carbsG: n.carbsG * factor,
    fatG: n.fatG * factor,
  };
}

export function forGrams(per100: Per100g, grams: number): Nutrition {
  return scale(per100, grams / 100);
}

export function addUp(items: Nutrition[]): Nutrition {
  return items.reduce<Nutrition>(
    (sum, n) => ({
      kcal: sum.kcal + n.kcal,
      proteinG: sum.proteinG + n.proteinG,
      carbsG: sum.carbsG + n.carbsG,
      fatG: sum.fatG + n.fatG,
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

export function per100gProblem(p: Per100g): string | null {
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
