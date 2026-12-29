import { describe, it, expect } from 'vitest';
import { ZERO, addUp, divide, energyMismatch, forGrams, labelProblem, normaliseName, per100gProblem, times } from '@/domain/nutrition';

describe('nutrition maths', () => {
  it('scales per 100 g to grams', () => {
    expect(forGrams({ kcal: 106, proteinG: 22.5, carbsG: 0, fatG: 1.93, fibreG: null }, 200))
      .toEqual({ kcal: 212, proteinG: 45, carbsG: 0, fatG: 3.86, fibreG: 0, fibreUnknownKcal: 212 });
  });
  it('adds up and divides into portions', () => {
    const total = addUp([{ kcal: 212, proteinG: 45, carbsG: 0, fatG: 4, fibreG: 2, fibreUnknownKcal: 0 }, { kcal: 365, proteinG: 7, carbsG: 80, fatG: 1, fibreG: 3, fibreUnknownKcal: 100 }]);
    expect(total).toEqual({ kcal: 577, proteinG: 52, carbsG: 80, fatG: 5, fibreG: 5, fibreUnknownKcal: 100 });
    expect(divide(total, 2).kcal).toBe(288.5);
    expect(addUp([])).toEqual(ZERO);
  });
  it('multiplies by a factor', () => {
    expect(times({ kcal: 100, proteinG: 10, carbsG: 20, fatG: 5, fibreG: 2, fibreUnknownKcal: 40 }, 3))
      .toEqual({ kcal: 300, proteinG: 30, carbsG: 60, fatG: 15, fibreG: 6, fibreUnknownKcal: 120 });
  });
  it('normalises names', () => {
    expect(normaliseName('  Chicken   Breast. ')).toBe('chicken breast');
    expect(normaliseName('Sweet-chilli Sauce')).toBe('sweet-chilli sauce');
  });
  it('checks per 100 g limits', () => {
    expect(per100gProblem({ kcal: 250, proteinG: 5, carbsG: 40, fatG: 8 })).toBeNull();
    expect(per100gProblem({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 })).toBeNull();
    expect(per100gProblem({ kcal: 950, proteinG: 0, carbsG: 0, fatG: 100 })).toBeNull();
    expect(per100gProblem({ kcal: 951, proteinG: 0, carbsG: 0, fatG: 100 })).not.toBeNull();
    expect(per100gProblem({ kcal: 400, proteinG: 51, carbsG: 51, fatG: 0 })).toBeNull();
    expect(per100gProblem({ kcal: 400, proteinG: 51, carbsG: 51, fatG: 1 })).not.toBeNull();
    expect(per100gProblem({ kcal: -1, proteinG: 0, carbsG: 0, fatG: 0 })).not.toBeNull();
    expect(per100gProblem({ kcal: Number.NaN, proteinG: 0, carbsG: 0, fatG: 0 })).not.toBeNull();
    expect(per100gProblem({ kcal: 1000, proteinG: 0, carbsG: 0, fatG: 100 })).not.toBeNull();
    expect(per100gProblem({ kcal: 400, proteinG: 60, carbsG: 50, fatG: 0 })).not.toBeNull();
    expect(per100gProblem({ kcal: 100, proteinG: -1, carbsG: 0, fatG: 0 })).not.toBeNull();
    expect(per100gProblem({ kcal: 100, proteinG: 101, carbsG: 0, fatG: 0 })).not.toBeNull();
  });
});

describe('labelProblem', () => {
  const figures = { proteinG: 10, carbsG: 60, fatG: 8 };

  it('accepts real figures in either unit, up to the limit', () => {
    expect(labelProblem({ value: 1630, unit: 'kj', ...figures })).toBeNull();
    expect(labelProblem({ value: 3974, unit: 'kj', ...figures })).toBeNull();
    expect(labelProblem({ value: 950, unit: 'kcal', ...figures })).toBeNull();
  });

  it('names the energy limit in kJ for a kJ owner', () => {
    for (const value of [3975, 5000, -1, Number.NaN]) {
      const problem = labelProblem({ value, unit: 'kj', ...figures });
      expect(problem).toBe('Enter energy from 0 up to 3,974 kJ per 100 g.');
    }
  });

  it('names the energy limit in kcal for a kcal owner', () => {
    expect(labelProblem({ value: 951, unit: 'kcal', ...figures })).toBe('Enter energy from 0 up to 950 kcal per 100 g.');
    expect(labelProblem({ value: -1, unit: 'kcal', ...figures })).toBe('Enter energy from 0 up to 950 kcal per 100 g.');
  });

  it('still explains the macros once the energy is fine', () => {
    expect(labelProblem({ value: 1630, unit: 'kj', proteinG: 10, carbsG: 60, fatG: 101 })).toBe(
      'Fat per 100 g must be between 0 and 100 g.',
    );
    expect(labelProblem({ value: 1630, unit: 'kj', proteinG: 60, carbsG: 60, fatG: 0 })).toMatch(/together/);
  });

  it('checks fibre last, and a blank box is fine', () => {
    expect(labelProblem({ value: 1630, unit: 'kj', ...figures, fibreG: null })).toBeNull();
    expect(labelProblem({ value: 1630, unit: 'kj', ...figures, fibreG: 101 })).toBe('Fibre per 100 g must be between 0 and 100 g.');
    expect(labelProblem({ value: 5000, unit: 'kj', ...figures, fibreG: 101 })).toMatch(/energy/);
  });
});

describe('energyMismatch', () => {
  it('is false when the energy agrees with the macros', () => {
    expect(energyMismatch({ kcal: 390, proteinG: 10, carbsG: 60, fatG: 8 })).toBe(false);
  });
  it('is true for kJ typed as kcal, and for energy far below the macros', () => {
    expect(energyMismatch({ kcal: 1630, proteinG: 10, carbsG: 60, fatG: 8 })).toBe(true);
    expect(energyMismatch({ kcal: 100, proteinG: 10, carbsG: 60, fatG: 8 })).toBe(true);
  });
  it('is false at the 0.6 and 1.6 edges, and when either side is 40 or less', () => {
    expect(energyMismatch({ kcal: 120, proteinG: 0, carbsG: 50, fatG: 0 })).toBe(false);
    expect(energyMismatch({ kcal: 320, proteinG: 0, carbsG: 50, fatG: 0 })).toBe(false);
    expect(energyMismatch({ kcal: 40, proteinG: 0, carbsG: 5, fatG: 0 })).toBe(false);
    expect(energyMismatch({ kcal: 300, proteinG: 0, carbsG: 0, fatG: 0 })).toBe(false);
  });
});
