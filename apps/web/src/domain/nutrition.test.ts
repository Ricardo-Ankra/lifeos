import { describe, it, expect } from 'vitest';
import { ZERO, addUp, divide, forGrams, normaliseName, per100gProblem, times } from '@/domain/nutrition';

describe('nutrition maths', () => {
  it('scales per 100 g to grams', () => {
    expect(forGrams({ kcal: 106, proteinG: 22.5, carbsG: 0, fatG: 1.93 }, 200))
      .toEqual({ kcal: 212, proteinG: 45, carbsG: 0, fatG: 3.86 });
  });
  it('adds up and divides into portions', () => {
    const total = addUp([{ kcal: 212, proteinG: 45, carbsG: 0, fatG: 4 }, { kcal: 365, proteinG: 7, carbsG: 80, fatG: 1 }]);
    expect(total).toEqual({ kcal: 577, proteinG: 52, carbsG: 80, fatG: 5 });
    expect(divide(total, 2).kcal).toBe(288.5);
    expect(addUp([])).toEqual(ZERO);
  });
  it('multiplies by a factor', () => {
    expect(times({ kcal: 100, proteinG: 10, carbsG: 20, fatG: 5 }, 3))
      .toEqual({ kcal: 300, proteinG: 30, carbsG: 60, fatG: 15 });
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
