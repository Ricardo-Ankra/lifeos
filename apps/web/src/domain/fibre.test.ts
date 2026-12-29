import { describe, expect, it } from 'vitest';
import {
  cleanFibre,
  editedFibre,
  fibreOrNone,
  fibreProblem,
  fibreState,
  fibreToSave,
  sameAsShown,
  storedFibre,
  totalFibre,
  withoutSmallGap,
} from './fibre';
import { addUp, divide, forGrams, times } from './nutrition';

const beans = { kcal: 127, proteinG: 9, carbsG: 16, fatG: 0.5, fibreG: 7.4 };
const wrap = { kcal: 110, proteinG: 3, carbsG: 20, fatG: 2, fibreG: null };
const water = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: null };

describe('adding up fibre', () => {
  it('keeps the grams known apart from the calories not known', () => {
    const total = addUp([forGrams(beans, 200), forGrams(wrap, 100)]);
    expect(total).toMatchObject({ kcal: 364, fibreUnknownKcal: 110 });
    expect(total.fibreG).toBeCloseTo(14.8, 9);
    expect(fibreState(total)).toBe('partly');
  });

  it('scales both', () => {
    const half = divide(addUp([forGrams(beans, 200), forGrams(wrap, 100)]), 2);
    expect(half.fibreG).toBeCloseTo(7.4, 9);
    expect(half.fibreUnknownKcal).toBe(55);
  });

  it('is complete with no gap, and food without calories never makes one', () => {
    expect(fibreState(addUp([forGrams(beans, 200), forGrams(water, 500)]))).toBe('complete');
    expect(fibreState(addUp([]))).toBe('complete');
  });

  it('is not known, not "at least 0", for any share of a meal without figures', () => {
    const meal = addUp([forGrams(wrap, 33.3), forGrams(wrap, 71.7), forGrams(water, 100)]);
    for (const share of [0.1, 0.3, 0.7, 1.15, 3]) {
      const eaten = times(divide(meal, 3), share);
      expect(fibreState(eaten)).toBe('unknown');
      expect(storedFibre(eaten)).toEqual({ fibreG: null, fibreUnknownKcal: 0 });
    }
  });

  it('is partly known when the known part is 0 g', () => {
    expect(fibreState({ kcal: 300, fibreG: 0, fibreUnknownKcal: 110 })).toBe('partly');
  });
});

describe('fibre rules', () => {
  it('stores a total and reads it back', () => {
    for (const total of [
      { kcal: 364, fibreG: 14.8, fibreUnknownKcal: 110 },
      { kcal: 110, fibreG: 0, fibreUnknownKcal: 110 },
    ]) {
      expect(totalFibre({ kcal: total.kcal, ...storedFibre(total) })).toEqual({
        fibreG: total.fibreG,
        fibreUnknownKcal: total.fibreUnknownKcal,
      });
    }
    // An entry from before the release.
    expect(totalFibre({ kcal: 420, fibreG: null, fibreUnknownKcal: 0 })).toEqual({ fibreG: 0, fibreUnknownKcal: 420 });
  });

  it('ignores up to 25 kcal without a figure in a day', () => {
    expect(withoutSmallGap({ kcal: 900, fibreG: 12, fibreUnknownKcal: 25 }).fibreUnknownKcal).toBe(0);
    expect(withoutSmallGap({ kcal: 900, fibreG: 12, fibreUnknownKcal: 26 }).fibreUnknownKcal).toBe(26);
  });

  it('takes an automatic figure only from 0 to 100', () => {
    expect([0, 7.4, 100, 100.1, -0.1, Number.NaN, null, undefined, '3'].map((g) => cleanFibre(g))).toEqual([
      0, 7.4, 100, null, null, null, null, null, null,
    ]);
    expect(cleanFibre(140, 1000)).toBe(140);
  });

  it('lets the AI say a food has none, and nothing else', () => {
    expect(fibreOrNone(null, 0)).toBe(0);
    for (const says of [3, 0.1, null, undefined]) expect(fibreOrNone(null, says)).toBeNull();
    expect(fibreOrNone(2.6, 0)).toBe(2.6);
  });
});

describe('editedFibre', () => {
  const partly = { fibreG: 14.83, fibreUnknownKcal: 110 };
  const none = { fibreG: null, fibreUnknownKcal: 0 };
  it.each([
    ['untouched', partly, 14.8, 364, partly],
    ['untouched, fewer calories', partly, 14.8, 90, { fibreG: 14.83, fibreUnknownKcal: 90 }],
    ['no box on the form', partly, undefined, 364, partly],
    ['changed is the whole entry', partly, 20, 364, { fibreG: 20, fibreUnknownKcal: 0 }],
    ['cleared', partly, null, 364, none],
    ['blank stays blank', none, null, 300, none],
    ['no box on an entry not known', none, undefined, 300, none],
    ['filled in', none, 6, 300, { fibreG: 6, fibreUnknownKcal: 0 }],
  ])('%s', (_n, before, typed, kcal, want) => {
    expect(editedFibre(before, typed, kcal)).toEqual(want);
  });
});

describe('typed fibre', () => {
  it.each([
    [{ source: 'label', fibreG: 10.74 }, null, 10.74],
    [{ source: 'label', fibreG: 10.74 }, undefined, 10.74],
    [{ source: 'label', fibreG: 10.74 }, 10.7, 10.74], // untouched box
    [{ source: 'label', fibreG: 10.74 }, 9, 9],
    [{ source: 'estimate', fibreG: 3 }, null, null],
    [{ source: 'estimate', fibreG: 0 }, null, 0],
    [null, null, null],
    [null, 4, 4],
  ] as const)('over %o a label with %s saves %s', (existing, typed, want) => {
    expect(fibreToSave(existing, typed)).toBe(want);
  });

  it('knows an untouched box from a typed figure', () => {
    expect(sameAsShown(10.74, 10.7)).toBe(true);
    expect(sameAsShown(0.44, 0.4)).toBe(true);
    expect(sameAsShown(0.04, 0)).toBe(true);
    expect(sameAsShown(10.74, 10.8)).toBe(false);
    expect(sameAsShown(null, 0)).toBe(false);
  });

  it('accepts a blank or missing box, and 0 to 100', () => {
    for (const g of [null, undefined, 0, 100]) expect(fibreProblem(g)).toBeNull();
    for (const g of [-0.1, 100.1, Number.NaN]) expect(fibreProblem(g)).toBe('Fibre per 100 g must be between 0 and 100 g.');
  });
});
