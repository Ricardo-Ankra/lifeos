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

export function per100gProblem(p: Per100g): string | null {
  if (!(p.kcal > 0)) return 'Calories per 100 g must be above 0.';
  if (p.kcal > 900) return 'Calories per 100 g cannot be more than 900.';
  const macros: [string, number][] = [
    ['Protein', p.proteinG],
    ['Carbs', p.carbsG],
    ['Fat', p.fatG],
  ];
  for (const [label, g] of macros) {
    if (!(g >= 0 && g <= 100)) return `${label} per 100 g must be between 0 and 100 g.`;
  }
  if (p.proteinG + p.carbsG + p.fatG > 100) return 'Protein, carbs and fat together cannot be more than 100 g per 100 g.';
  return null;
}
