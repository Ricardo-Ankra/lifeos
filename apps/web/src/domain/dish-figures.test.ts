import { describe, expect, it } from 'vitest';
import {
  correctedFigure,
  dishNote,
  extraWordsFound,
  lighterFigure,
  macrosAgree,
  restaurantKey,
  safeSourceUrl,
  sameRestaurant,
  settleMenu,
} from './dish-figures';

const est = (kcal: number, proteinG = 30, carbsG = 60, fatG = 30, fibreG: number | null = null) =>
  ({ kcal, proteinG, carbsG, fatG, fibreG });
const listed = (
  kcal: number,
  proteinG: number | null = null,
  carbsG: number | null = null,
  fatG: number | null = null,
  fibreG: number | null = null,
) =>
  ({ kcal, proteinG, carbsG, fatG, fibreG });

describe('restaurant names', () => {
  it('ignores case, spaces, apostrophes, accents and "the"', () => {
    expect(restaurantKey("  Nando's ")).toBe('nandos');
    expect(restaurantKey('The  Hussar Grill')).toBe('hussar grill');
    expect(restaurantKey('Café & Co.')).toBe('cafe co');
    expect(restaurantKey(' !! ')).toBe('');
  });
  it('accepts a found name only when every word was typed', () => {
    expect(sameRestaurant('The Hussar Grill', ['hussar grill camps bay'])).toBe(true);
    expect(sameRestaurant("Nando's", ['nandos'])).toBe(true);
    expect(sameRestaurant('Moonlight Grill', ['Zanzibar Grill Pofadder'])).toBe(false);
  });
});

describe('extraWordsFound', () => {
  it('is true when nothing was typed beyond the found name', () => {
    expect(extraWordsFound('The Hussar Grill', 'hussar grill', '')).toBe(true);
    expect(extraWordsFound('Steers', 'The Steers', 'Nothing about any area.')).toBe(true);
  });

  it('needs each typed word missing from the found name somewhere in the results', () => {
    const text = 'The Hussar Grill, Camps Bay. Steaks and grills on Victoria Road.';
    expect(extraWordsFound('The Hussar Grill', 'hussar grill camps bay', text)).toBe(true);
    expect(extraWordsFound('The Hussar Grill', 'hussar grill camps bay', 'The Hussar Grill, Rosebank.')).toBe(false);
    expect(extraWordsFound('The Hussar Grill', 'hussar grill camps bay', 'Hussar Grill, Camps Drift.')).toBe(false);
  });

  it('matches whole words only', () => {
    expect(extraWordsFound('The Hussar Grill', 'hussar grill camps bay', 'Camps Bayside branch')).toBe(false);
    expect(extraWordsFound('Steers', 'steers rose', 'Steers Rosebank')).toBe(false);
  });

  it('ignores case, accents and punctuation as restaurantKey does', () => {
    expect(extraWordsFound('The Hussar Grill', 'HUSSAR GRILL Camps-Bay!', 'hussar-grill/camps_bay')).toBe(true);
    expect(extraWordsFound('Café Paradiso', 'cafe paradiso Kloof Street', 'CAFÉ PARADISO, kloof street.')).toBe(true);
    expect(extraWordsFound('Steers', "steers st john's", 'Steers, St Johns Road')).toBe(true);
    expect(extraWordsFound('Steers', 'steers Rosébank', 'https://example.com/steers-rosebank')).toBe(true);
  });
});

describe('settleMenu', () => {
  const good = () => [
    { listed: listed(500), estimate: est(500) },
    { listed: listed(500), estimate: est(500) },
  ];
  const firstOf = (dish: { listed: ReturnType<typeof listed> | null; estimate: ReturnType<typeof est> }) =>
    settleMenu([dish, ...good()])[0];

  it("turns down Steers' Burger & Chips at 299 kcal and keeps the good figures", () => {
    const [chicken, burger, chips] = settleMenu([
      { listed: listed(520, 48, 20, 27), estimate: est(560) },
      { listed: listed(299), estimate: est(900, 35, 95, 42) },
      { listed: listed(380), estimate: est(400, 5, 50, 20) },
    ]);
    expect(chicken).toEqual({ figure: { kcal: 520, proteinG: 48, carbsG: 20, fatG: 27, fibreG: null }, basis: 'menu', rejectedKcal: null });
    expect(burger).toEqual({ figure: est(900, 35, 95, 42), basis: 'estimate', rejectedKcal: 299 });
    expect(chips.basis).toBe('menu');
    expect(chips.figure.proteinG).toBeCloseTo(4.75);
  });
  it("uses none of a menu whose figures are per 100 g, as Nando's is", () => {
    const settled = settleMenu([
      { listed: listed(222), estimate: est(950) },
      { listed: listed(180), estimate: est(700) },
      { listed: listed(390), estimate: est(400) },
    ]);
    expect(settled.map((s) => s.basis)).toEqual(['estimate', 'estimate', 'estimate']);
    expect(settled.map((s) => s.rejectedKcal)).toEqual([222, 180, 390]);
  });
  it('exactly half failing is enough to use none', () => {
    const settled = settleMenu([
      { listed: listed(500), estimate: est(500) },
      { listed: listed(100), estimate: est(500) },
    ]);
    expect(settled.every((s) => s.basis === 'estimate')).toBe(true);
  });
  it('fills missing fibre from the estimate, scaled, and keeps a gap a gap', () => {
    expect(firstOf({ listed: listed(500), estimate: est(1000, 40, 80, 50, 6) }).basis).toBe('estimate');
    expect(firstOf({ listed: listed(500), estimate: est(625, 25, 50, 31, 6) }).figure.fibreG).toBeCloseTo(4.8);
    expect(firstOf({ listed: listed(500, null, null, null, 9), estimate: est(500, 20, 40, 25, 6) }).figure.fibreG).toBe(9);
    expect(firstOf({ listed: listed(500, null, null, null, 0), estimate: est(500, 20, 40, 25, 6) }).figure.fibreG).toBe(0);
    expect(firstOf({ listed: listed(500), estimate: est(500, 20, 40, 25, null) }).figure.fibreG).toBeNull();
  });
  it('returns an empty list for no dishes', () => {
    expect(settleMenu([])).toEqual([]);
  });
  it('fails 19 and 4,001 kcal, passes 20 and 4,000 kcal', () => {
    expect(firstOf({ listed: listed(19), estimate: est(19) }).basis).toBe('estimate');
    expect(firstOf({ listed: listed(4001), estimate: est(4001) }).basis).toBe('estimate');
    expect(firstOf({ listed: listed(20), estimate: est(20) }).basis).toBe('menu');
    expect(firstOf({ listed: listed(4000), estimate: est(4000) }).basis).toBe('menu');
  });
  it('passes 70% of the estimate and fails 69%', () => {
    expect(firstOf({ listed: listed(700), estimate: est(1000) }).basis).toBe('menu');
    const low = firstOf({ listed: listed(690), estimate: est(1000) });
    expect(low.basis).toBe('estimate');
    expect(low.rejectedKcal).toBe(690);
  });
  it('checks the macros only when all three are given', () => {
    // 4 x 0 + 4 x 168.75 + 9 x 0 = 675, which is 35% over 500
    expect(firstOf({ listed: listed(500, 0, 168.75, 0), estimate: est(500) }).basis).toBe('menu');
    expect(firstOf({ listed: listed(500, 0, 170, 0), estimate: est(500) }).basis).toBe('estimate');
    expect(firstOf({ listed: listed(500, 0, 170, null), estimate: est(500) }).basis).toBe('menu');
  });
  it('gives a dish with no listed figure the estimate, and does not count it towards the half', () => {
    const [none, a, b] = settleMenu([
      { listed: null, estimate: est(600) },
      { listed: listed(500), estimate: est(500) },
      { listed: listed(500), estimate: est(500) },
    ]);
    expect(none).toEqual({ figure: est(600), basis: 'estimate', rejectedKcal: null });
    expect(a.basis).toBe('menu');
    expect(b.basis).toBe('menu');
    const [only, bad] = settleMenu([
      { listed: null, estimate: est(600) },
      { listed: listed(500), estimate: est(500) },
      { listed: listed(500), estimate: est(500) },
      { listed: listed(100), estimate: est(500) },
    ]);
    expect(only.basis).toBe('estimate');
    expect(bad.basis).toBe('menu');
  });
});

describe('macrosAgree', () => {
  it('is true when protein, carbs and fat come near the energy', () => {
    expect(macrosAgree({ kcal: 653.7, proteinG: 30.99, carbsG: 76.68, fatG: 25.65 })).toBe(true);
    expect(macrosAgree({ kcal: 100, proteinG: 0, carbsG: 0, fatG: 14.5 })).toBe(true);
  });

  it('is false when they are far from it', () => {
    expect(macrosAgree({ kcal: 480, proteinG: 39, carbsG: 37, fatG: 39 })).toBe(false);
    expect(macrosAgree({ kcal: 229.7, proteinG: 6.53, carbsG: 6.94, fatG: 7.72 })).toBe(false);
  });
});

describe('correctedFigure', () => {
  it('scales a blank macro from the old one', () => {
    expect(correctedFigure(est(1000, 40, 80, 50), listed(500, 30))).toEqual({ kcal: 500, proteinG: 30, carbsG: 40, fatG: 25, fibreG: null });
  });
});

describe('lighterFigure', () => {
  it('subtracts a normal saving', () => {
    expect(lighterFigure(est(800, 40, 90, 30), est(200, 10, 40, 5))).toEqual({ kcal: 600, proteinG: 30, carbsG: 50, fatG: 25, fibreG: null });
  });
  it('refuses a saving of 29 kcal', () => {
    expect(lighterFigure(est(800), est(29, 1, 1, 1))).toBeNull();
  });
  it('accepts 30 kcal', () => {
    expect(lighterFigure(est(800), est(30, 1, 1, 1))?.kcal).toBe(770);
  });
  it('refuses a saving that leaves under 20% of the dish', () => {
    expect(lighterFigure(est(500), est(450, 1, 1, 1))).toBeNull();
    expect(lighterFigure(est(500), est(400, 1, 1, 1))?.kcal).toBe(100);
  });
  it('floors macros at 0', () => {
    expect(lighterFigure(est(800, 5, 90, 30), est(100, 20, 10, 5))).toEqual({ kcal: 700, proteinG: 0, carbsG: 80, fatG: 25, fibreG: null });
  });
});

describe('fibre of a corrected or lighter dish', () => {
  it('scales fibre when the owner leaves it blank', () => {
    expect(correctedFigure(est(1000, 40, 80, 50, 8), listed(500)).fibreG).toBe(4);
    expect(correctedFigure(est(1000, 40, 80, 50, null), listed(500)).fibreG).toBeNull();
    expect(correctedFigure(est(1000, 40, 80, 50, null), listed(500, null, null, null, 7)).fibreG).toBe(7);
  });
  it('takes off the fibre a lighter order saves, never below 0, and only when both are known', () => {
    const left = (has: number | null, saves: number | null) =>
      lighterFigure(est(800, 40, 90, 30, has), est(200, 10, 40, 5, saves))?.fibreG;
    expect([left(9, 4), left(3, 4), left(null, 4), left(9, null)]).toEqual([5, 0, null, null]);
  });
});

describe('safeSourceUrl', () => {
  it('keeps http and https only', () => {
    expect(safeSourceUrl('https://www.menucalories.co.za/steers')).toBe('https://www.menucalories.co.za/steers');
    expect(safeSourceUrl('http://example.com/a')).toBe('http://example.com/a');
    expect(safeSourceUrl('javascript:alert(1)')).toBeNull();
    expect(safeSourceUrl('data:text/html,x')).toBeNull();
    expect(safeSourceUrl('not a url')).toBeNull();
    expect(safeSourceUrl(null)).toBeNull();
  });
});

describe('dishNote', () => {
  it('words the four notes', () => {
    expect(dishNote('Steers', 'menu', 'https://www.menucalories.co.za/steers')).toBe('Steers. Figure from menucalories.co.za.');
    expect(dishNote('Steers', 'menu', null)).toBe('Steers. Figure from the menu.');
    expect(dishNote('Steers', 'menu', 'javascript:alert(1)')).toBe('Steers. Figure from the menu.');
    expect(dishNote('Steers', 'estimate', null)).toBe('Steers. Estimated.');
    expect(dishNote('Steers', 'owner', null)).toBe('Steers. Your figure.');
  });
});
