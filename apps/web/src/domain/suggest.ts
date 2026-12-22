import type { IngredientState } from '../db/schema';
import { addUp, forGrams, times, type Nutrition, type Per100g } from './nutrition';
import { slotHasPassed, type Slot } from './forecast';

/** What is left of today: a calorie ceiling and the grams still wanted. */
export type Aim = { kcalCeiling: number; proteinG: number; fatG: number; carbsG: number };
export type FoodOption = {
  id: string;
  name: string;
  state: IngredientState;
  per100g: Per100g;
  servingG: number | null;
  servingName: string | null;
};
export type MealOption = { id: string; name: string; perPortion: Nutrition };
export type Step = { grams: number; servings: number | null };
export type Part = { food: FoodOption; grams: number; servings: number | null };
export type Fit = { parts: Part[]; total: Nutrition; score: number };
export type Suggestion =
  | { kind: 'meal'; meal: MealOption; portions: number; total: Nutrition; score: number }
  | ({ kind: 'mix' } & Fit);

/**
 * Protein first, then calories (never over the ceiling), then fat and carbs, which give way. Lower scores fit better.
 * Tuned from the brief's starting proteinOver of 4: at 4 the owner's example (400 kcal, 30 g protein) came back with 36 g protein. 10 gave 33 g, 20 gives 31 g.
 */
export const WEIGHTS = { proteinUnder: 100, proteinOver: 20, kcalUnder: 30, fat: 1, carbs: 1 };

const FAT_CAP_G = 15;
const PROTEIN_FLOOR_G = 20;
const MAX_ROUNDS = 8;

function score(kcal: number, proteinG: number, carbsG: number, fatG: number, aim: Aim): number {
  if (kcal > aim.kcalCeiling) return Infinity;
  let sum = 0;
  if (aim.proteinG > 0) {
    // Floored like fat and carbs, so a few grams left do not make any protein count as far too much.
    const scale = Math.max(aim.proteinG, PROTEIN_FLOOR_G);
    const under = Math.max(0, aim.proteinG - proteinG) / scale;
    const over = Math.max(0, proteinG - aim.proteinG) / scale;
    sum += WEIGHTS.proteinUnder * under ** 2 + WEIGHTS.proteinOver * over ** 2;
  }
  sum += WEIGHTS.kcalUnder * ((aim.kcalCeiling - kcal) / aim.kcalCeiling) ** 2;
  sum += WEIGHTS.fat * ((fatG - Math.max(0, aim.fatG)) / Math.max(aim.fatG, 10)) ** 2;
  sum += WEIGHTS.carbs * ((carbsG - Math.max(0, aim.carbsG)) / Math.max(aim.carbsG, 20)) ** 2;
  return sum;
}

export function scoreTotal(total: Nutrition, aim: Aim): number {
  return score(total.kcal, total.proteinG, total.carbsG, total.fatG, aim);
}

/** Oil, butter and the like: a spoonful, never the meal. */
export function isMostlyFat(food: FoodOption): boolean {
  return food.per100g.fatG >= 80;
}

/** A mix worth offering: it has something besides fat, and at most one mostly-fat food. */
export function isMealMix(foods: FoodOption[]): boolean {
  return !foods.every(isMostlyFat) && foods.filter(isMostlyFat).length <= 1;
}

function capFat(food: FoodOption, steps: Step[]): Step[] {
  if (!isMostlyFat(food)) return steps;
  const kept = steps.filter((s) => s.grams <= FAT_CAP_G);
  return kept.length > 0 ? kept : gramSteps(5, FAT_CAP_G);
}

function gramSteps(from: number, to: number): Step[] {
  const steps: Step[] = [];
  for (let g = from; g <= to; g += 5) steps.push({ grams: g, servings: null });
  return steps;
}

export function foodSteps(food: FoodOption): Step[] {
  if (food.servingG !== null && food.servingG > 0) {
    const steps: Step[] = [];
    for (let servings = 0.5; servings <= 3; servings += 0.5) {
      steps.push({ grams: Math.round(servings * food.servingG), servings });
    }
    return capFat(food, steps);
  }
  return isMostlyFat(food) ? gramSteps(5, FAT_CAP_G) : gramSteps(20, 400);
}

const round5 = (n: number) => Math.round(n / 5) * 5;

/** Steps for a food the AI proposed: 0.5x to 1.5x of its grams, in 5 g steps. */
export function stepsAround(food: FoodOption, grams: number): Step[] {
  const from = Math.max(5, round5(0.5 * grams));
  const to = Math.max(5, round5(1.5 * grams));
  return capFat(food, gramSteps(from, to));
}

/** Coordinate descent over each food's steps: the best combination it finds, or null when none fits under the ceiling. */
export function fitParts(aim: Aim, items: { food: FoodOption; steps: Step[] }[]): Fit | null {
  if (items.length === 0 || items.some((i) => i.steps.length === 0)) return null;
  const nutrition = items.map((i) => i.steps.map((s) => forGrams(i.food.per100g, s.grams)));
  const chosen = items.map(() => 0);
  const totalOf = () => addUp(chosen.map((c, i) => nutrition[i][c]));
  let best = scoreTotal(totalOf(), aim);
  // Scored without allocating: the others' sum is fixed while one item's steps are tried.
  const restOf = (skip: number) => {
    let k = 0, p = 0, c = 0, f = 0;
    for (let j = 0; j < items.length; j++) {
      if (j === skip) continue;
      const n = nutrition[j][chosen[j]];
      k += n.kcal; p += n.proteinG; c += n.carbsG; f += n.fatG;
    }
    return { k, p, c, f };
  };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let changed = false;
    for (let i = 0; i < items.length; i++) {
      const keep = chosen[i];
      let bestStep = keep;
      const rest = restOf(i);
      for (let s = 0; s < items[i].steps.length; s++) {
        if (s === keep) continue;
        const n = nutrition[i][s];
        const trial = score(rest.k + n.kcal, rest.p + n.proteinG, rest.c + n.carbsG, rest.f + n.fatG, aim);
        if (trial < best) {
          best = trial;
          bestStep = s;
        }
      }
      chosen[i] = bestStep;
      if (bestStep !== keep) changed = true;
    }
    if (!changed) break;
  }
  if (!Number.isFinite(best)) return null;
  return {
    parts: items.map((item, i) => ({ food: item.food, grams: item.steps[chosen[i]].grams, servings: item.steps[chosen[i]].servings })),
    total: totalOf(),
    score: best,
  };
}

function bestPortion(aim: Aim, meal: MealOption): Suggestion | null {
  let best: Suggestion | null = null;
  for (let portions = 0.5; portions <= 2; portions += 0.25) {
    const total = times(meal.perPortion, portions);
    const score = scoreTotal(total, aim);
    if (Number.isFinite(score) && (best === null || score < best.score)) best = { kind: 'meal', meal, portions, total, score };
  }
  return best;
}

function topBy(foods: FoodOption[], value: (f: FoodOption) => number, n: number): FoodOption[] {
  return [...foods].sort((a, b) => value(b) - value(a) || a.id.localeCompare(b.id)).slice(0, n);
}

const perKcal = (grams: (f: FoodOption) => number) => (f: FoodOption) => grams(f) / f.per100g.kcal;

/** Up to `limit` meals that fit what is left: saved meals in portions, and mixes of one to three saved foods. */
export function suggestMeals(aim: Aim, foods: FoodOption[], meals: MealOption[], limit = 3): Suggestion[] {
  if (!(aim.kcalCeiling > 0)) return [];
  const usable = foods.filter((f) => f.per100g.kcal > 0);
  const results: Suggestion[] = [];

  for (const meal of meals) {
    if (!(meal.perPortion.kcal > 0)) continue;
    const fit = bestPortion(aim, meal);
    if (fit) results.push(fit);
  }

  const stepsOf = new Map(usable.map((f) => [f.id, foodSteps(f)]));
  const item = (f: FoodOption) => ({ food: f, steps: stepsOf.get(f.id) as Step[] });
  const addMix = (group: FoodOption[]) => {
    if (!isMealMix(group)) return;
    const fit = fitParts(aim, group.map(item));
    if (fit) results.push({ kind: 'mix', ...fit });
  };

  for (const f of usable) addMix([f]);

  const pool = new Map<string, FoodOption>();
  for (const f of [
    ...topBy(usable, perKcal((x) => x.per100g.proteinG), 8),
    ...topBy(usable, perKcal((x) => x.per100g.carbsG), 8),
    ...topBy(usable, perKcal((x) => x.per100g.fatG), 4),
  ]) {
    pool.set(f.id, f);
  }
  const list = [...pool.values()];
  for (let a = 0; a < list.length; a++) {
    for (let b = a + 1; b < list.length; b++) {
      addMix([list[a], list[b]]);
      for (let c = b + 1; c < list.length; c++) addMix([list[a], list[b], list[c]]);
    }
  }

  results.sort((x, y) => x.score - y.score);
  const taken: Suggestion[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    if (taken.length >= limit) break;
    if (r.kind === 'mix') {
      const key = r.parts.map((p) => p.food.id).sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
    }
    taken.push(r);
  }
  return taken;
}

const SLOT_ORDER: Slot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

/** Which planned meal a suggestion most likely replaces: the first not yet eaten, else the last of the day. */
export function defaultInsteadOf(choices: { planItemId: string; slot: Slot }[], now: Date): string | null {
  if (choices.length === 0) return null;
  const ordered = [...choices].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
  const next = ordered.find((c) => !slotHasPassed(c.slot, now));
  return (next ?? ordered[ordered.length - 1]).planItemId;
}
