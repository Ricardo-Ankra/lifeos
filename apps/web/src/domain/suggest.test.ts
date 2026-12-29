import { describe, expect, it } from 'vitest';
import { defaultInsteadOf, foodSteps, isMostlyFat, scoreTotal, stepsAround, suggestMeals, type Aim, type FoodOption, type MealOption } from './suggest';

function food(id: string, name: string, kcal: number, proteinG: number, carbsG: number, fatG: number, serving?: [number, string]): FoodOption {
  return {
    id,
    name,
    state: 'cooked',
    per100g: { kcal, proteinG, carbsG, fatG, fibreG: null },
    servingG: serving ? serving[0] : null,
    servingName: serving ? serving[1] : null,
  };
}

const chicken = food('chicken', 'Chicken breast', 165, 31, 0, 3.6);
const rice = food('rice', 'Basmati rice', 130, 2.7, 28, 0.3);
const broccoli = food('broccoli', 'Broccoli', 34, 2.8, 7, 0.4);
const oil = food('oil', 'Olive oil', 884, 0, 0, 100);
const cheddar = food('cheddar', 'Cheddar', 403, 25, 1.3, 33);
const egg = food('egg', 'Egg', 143, 12.6, 0.7, 9.5);
const wrap = food('wrap', 'Wholewheat wrap', 300, 9, 50, 7, [62, '1 wrap']);
const water = food('water', 'Water', 0, 0, 0, 0);
const foods = [chicken, rice, broccoli, oil, cheddar, egg, wrap, water];
// A realistic My foods list: saved meals leave both oil and butter behind.
const butter = food('butter', 'Butter', 717, 0.9, 0.1, 81);
const onion = food('onion', 'Onion', 40, 1.1, 9.3, 0.1);
const tomato = food('tomato', 'Tomato', 18, 0.9, 3.9, 0.2);
const realistic = [...foods, butter, onion, tomato];

const owners: Aim = { kcalCeiling: 400, proteinG: 30, fatG: 10, carbsG: 20 };
const tight: Aim = { kcalCeiling: 150, proteinG: 60, fatG: 0, carbsG: 0 };

function idsOf(s: ReturnType<typeof suggestMeals>[number]): string {
  return s.kind === 'mix' ? s.parts.map((p) => p.food.id).sort().join('+') : `meal:${s.meal.id}`;
}

describe('suggestMeals', () => {
  it('meets the owner’s example: protein first, under the ceiling, using the room', () => {
    const best = suggestMeals(owners, foods, [])[0];
    expect(best.total.proteinG).toBeGreaterThanOrEqual(27);
    expect(best.total.proteinG).toBeLessThanOrEqual(33);
    expect(best.total.kcal).toBeGreaterThanOrEqual(340);
    expect(best.total.kcal).toBeLessThanOrEqual(400);
  });

  it('never goes over the ceiling', () => {
    for (const aim of [owners, tight]) {
      for (const s of suggestMeals(aim, foods, [])) {
        expect(s.total.kcal).toBeLessThanOrEqual(aim.kcalCeiling);
      }
    }
  });

  it('never suggests oil alone and caps it at 15 g', () => {
    for (const aim of [owners, tight, { kcalCeiling: 600, proteinG: 0, fatG: 40, carbsG: 0 }]) {
      for (const s of suggestMeals(aim, foods, [], 10)) {
        if (s.kind !== 'mix') continue;
        expect(s.parts.length === 1 && s.parts[0].food.id === 'oil').toBe(false);
        for (const p of s.parts) if (p.food.id === 'oil') expect(p.grams).toBeLessThanOrEqual(15);
      }
    }
  });

  it('puts at most one mostly-fat food in a mix, and never a mix of fats alone', () => {
    const aims: Aim[] = [
      { kcalCeiling: 120, proteinG: 0, fatG: 15, carbsG: 0 },
      { kcalCeiling: 250, proteinG: 2, fatG: 25, carbsG: 0 },
      { kcalCeiling: 400, proteinG: 3, fatG: 10, carbsG: 40 },
      owners,
    ];
    for (const aim of aims) {
      for (const s of suggestMeals(aim, realistic, [], 10)) {
        if (s.kind !== 'mix') continue;
        expect(s.parts.filter((p) => isMostlyFat(p.food)).length).toBeLessThanOrEqual(1);
        expect(s.parts.every((p) => isMostlyFat(p.food))).toBe(false);
      }
    }
  });

  it('gives a sensible meal when 0 g or only 3 g of protein is left', () => {
    for (const proteinG of [0, 3]) {
      const aim: Aim = { kcalCeiling: 400, proteinG, fatG: 10, carbsG: 40 };
      for (const s of suggestMeals(aim, realistic, [])) {
        // No card is mostly fat, and each uses the room.
        expect(s.total.fatG * 9).toBeLessThan(s.total.kcal * 0.4);
        expect(s.total.kcal).toBeGreaterThanOrEqual(300);
        // A few grams of protein left is not a reason to ban protein: it stays modest, not near zero or huge.
        expect(s.total.proteinG).toBeLessThanOrEqual(proteinG + 25);
      }
    }
  });

  it('shows no more kcal than the room, as the figures are shown', () => {
    const aim: Aim = { kcalCeiling: 400.4, proteinG: 30, fatG: 10, carbsG: 20 };
    expect(scoreTotal({ kcal: 400.6, proteinG: 30, carbsG: 20, fatG: 10, fibreG: 0, fibreUnknownKcal: 0 }, aim)).toBe(Infinity);
    expect(Number.isFinite(scoreTotal({ kcal: 400.4, proteinG: 30, carbsG: 20, fatG: 10, fibreG: 0, fibreUnknownKcal: 0 }, aim))).toBe(true);
    for (const s of suggestMeals(aim, realistic, [], 10)) expect(Math.round(s.total.kcal)).toBeLessThanOrEqual(Math.round(aim.kcalCeiling));
  });

  it('returns nothing when there is no room', () => {
    expect(suggestMeals({ kcalCeiling: 0, proteinG: 30, fatG: 10, carbsG: 20 }, foods, [])).toEqual([]);
  });

  it('drops protein from the score when none is left', () => {
    const aim: Aim = { kcalCeiling: 400, proteinG: 0, fatG: 10, carbsG: 20 };
    const a = scoreTotal({ kcal: 300, proteinG: 5, carbsG: 20, fatG: 10, fibreG: 0, fibreUnknownKcal: 0 }, aim);
    const b = scoreTotal({ kcal: 300, proteinG: 50, carbsG: 20, fatG: 10, fibreG: 0, fibreUnknownKcal: 0 }, aim);
    expect(a).toBe(b);
  });

  it('leaves out foods and meals with no energy', () => {
    const empty: MealOption = { id: 'empty', name: 'Nothing', perPortion: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: 0, fibreUnknownKcal: 0 } };
    const results = suggestMeals(owners, foods, [empty], 10);
    expect(results.length).toBeGreaterThan(0);
    for (const s of results) {
      if (s.kind === 'meal') expect(s.meal.id).not.toBe('empty');
      else for (const p of s.parts) expect(p.food.id).not.toBe('water');
    }
    expect(results.some((s) => s.kind === 'mix' && s.parts.some((p) => p.food.id === 'chicken'))).toBe(true);
  });

  it('uses whole and half servings for foods with a serving', () => {
    const aim: Aim = { kcalCeiling: 500, proteinG: 15, fatG: 10, carbsG: 60 };
    const allowed = [0.5, 1, 1.5, 2, 2.5, 3];
    let seen = 0;
    for (const s of suggestMeals(aim, foods, [], 10)) {
      if (s.kind !== 'mix') continue;
      for (const p of s.parts) {
        if (p.food.id !== 'wrap') continue;
        seen++;
        expect(allowed).toContain(p.servings);
        expect(p.grams).toBe(Math.round((p.servings as number) * 62));
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('scales a saved meal in quarter portions', () => {
    const meal: MealOption = { id: 'stew', name: 'Stew', perPortion: { kcal: 300, proteinG: 30, carbsG: 20, fatG: 10, fibreG: 0, fibreUnknownKcal: 0 } };
    const aim: Aim = { kcalCeiling: 400, proteinG: 40, fatG: 10, carbsG: 20 };
    const hit = suggestMeals(aim, [], [meal]).find((s) => s.kind === 'meal');
    expect(hit).toBeDefined();
    if (hit && hit.kind === 'meal') {
      expect(hit.portions * 4).toBe(Math.round(hit.portions * 4));
      expect(hit.portions).toBeGreaterThanOrEqual(0.5);
      expect(hit.portions).toBeLessThanOrEqual(2);
    }
  });

  it('gives distinct suggestions', () => {
    const ids = suggestMeals(owners, foods, [], 3).map(idsOf);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('answers within 500 ms for 100 foods and 30 meals', () => {
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const many: FoodOption[] = Array.from({ length: 100 }, (_, i) => {
      const p = rnd() * 30;
      const c = rnd() * 50;
      const f = rnd() * 20;
      return food(`f${i}`, `Food ${i}`, 4 * p + 4 * c + 9 * f + 5, p, c, f, i % 3 === 0 ? [50, 'piece'] : undefined);
    });
    const meals: MealOption[] = Array.from({ length: 30 }, (_, i) => ({
      id: `m${i}`,
      name: `Meal ${i}`,
      perPortion: { kcal: 200 + rnd() * 500, proteinG: rnd() * 50, carbsG: rnd() * 80, fatG: rnd() * 30, fibreG: 0, fibreUnknownKcal: 0 },
    }));
    const start = performance.now();
    suggestMeals(owners, many, meals);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('keeps every step of a mostly-fat food at 15 g or less', () => {
    const ghee = food('ghee', 'Ghee', 900, 0, 0, 99.5, [40, '1 tbsp']);
    for (const s of foodSteps(ghee)) expect(s.grams).toBeLessThanOrEqual(15);
    for (const s of stepsAround(oil, 40)) expect(s.grams).toBeLessThanOrEqual(15);
    expect(stepsAround(oil, 40).length).toBeGreaterThan(0);
  });

  it('suggests the same with fibre figures as without', () => {
    const shape = (list: ReturnType<typeof suggestMeals>) =>
      list.map((s) => [idsOf(s), s.score, s.kind === 'mix' ? s.parts.map((p) => p.grams) : null]);
    const withFibre = realistic.map((f, i) => ({ ...f, per100g: { ...f.per100g, fibreG: i } }));
    for (const aim of [owners, tight]) {
      expect(shape(suggestMeals(aim, withFibre, []))).toEqual(shape(suggestMeals(aim, realistic, [])));
    }
  });
});

describe('defaultInsteadOf', () => {
  const lunchDinner = [
    { planItemId: 'd', slot: 'dinner' as const },
    { planItemId: 'l', slot: 'lunch' as const },
  ];
  it('picks the first meal not yet eaten', () => {
    expect(defaultInsteadOf(lunchDinner, new Date('2026-12-15T08:00:00Z'))).toBe('l'); // 10:00
  });
  it('picks the last meal when all have passed', () => {
    expect(defaultInsteadOf(lunchDinner, new Date('2026-12-15T19:00:00Z'))).toBe('d'); // 21:00
  });
  it('treats a snack as not passed until the day is over', () => {
    const choices = [
      { planItemId: 'd', slot: 'dinner' as const },
      { planItemId: 's', slot: 'snack' as const },
    ];
    expect(defaultInsteadOf(choices, new Date('2026-12-15T19:00:00Z'))).toBe('s');
  });
  it('is null with no choices', () => {
    expect(defaultInsteadOf([], new Date('2026-12-15T08:00:00Z'))).toBeNull();
  });
});
