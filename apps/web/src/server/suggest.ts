import type { Db } from '@/db/client';
import { weekDays, weekStartOf, logDayFor } from '@/domain/dates';
import { dayOutlook, type Slot } from '@/domain/forecast';
import { MACRO_KEYS } from '@/domain/macros';
import type { Nutrition } from '@/domain/nutrition';
import { suggestMeals, type Aim, type FoodOption, type Part, type Suggestion } from '@/domain/suggest';
import { ValidationError } from './errors';
import { listFoods } from './my-foods';
import { loadWeekPlan, type DayPlan } from './plan';
import { PLAN_CHANGED } from './plan-log';
import { listMealOptions } from './recipes';
import { mixName, type MixLine, type SavedLine, type SuggestionPick } from './suggest-log';
import { loadWeekForecast } from './week';

export type InsteadChoice = { planItemId: string; slot: Slot; name: string; nutrition: Nutrition };
export type SuggestAim = { aim: Aim; instead: InsteadChoice | null; choices: InsteadChoice[] };
export type SuggestionCard = {
  key: string;
  title: string;
  lines: string[];
  total: Nutrition;
  ai: boolean;
  estimateNote: string | null;
  pick: SuggestionPick;
};
export type SuggestOutcome =
  | { status: 'ok'; aim: SuggestAim; cards: SuggestionCard[] }
  | { status: 'no-room'; aim: SuggestAim }
  | { status: 'incomplete' };

/** Today's meals the owner is eating and has not eaten, skipped or confirmed. */
export function insteadChoices(plan: DayPlan): InsteadChoice[] {
  return plan.items.flatMap((i) =>
    i.ownerEats && i.status === 'planned' && i.owner !== null
      ? [{ planItemId: i.id, slot: i.slot, name: i.recipeName, nutrition: i.owner }]
      : [],
  );
}

/** What is left of today, optionally counting a planned meal as not eaten. Null when the profile is incomplete. */
export async function loadSuggestAim(
  db: Db,
  userId: string,
  now: Date,
  insteadOf: string | null,
): Promise<SuggestAim | null> {
  const today = logDayFor(now);
  const weekStart = weekStartOf(today);
  const week = await loadWeekForecast(db, userId, weekStart, now);
  if (week.status !== 'ok') return null;
  const dayIndex = weekDays(weekStart).indexOf(today);
  const plan = (await loadWeekPlan(db, userId, weekStart, now))[dayIndex];
  const choices = insteadChoices(plan);
  const instead = insteadOf === null ? null : (choices.find((c) => c.planItemId === insteadOf) ?? null);
  if (insteadOf !== null && instead === null) throw new ValidationError({ form: PLAN_CHANGED });
  const committed = week.macroDays[dayIndex].committed;
  const left = (key: (typeof MACRO_KEYS)[number]) => week.macros[key] - committed[key] + (instead?.nutrition[key] ?? 0);
  return {
    aim: {
      kcalCeiling: dayOutlook(week.forecast, dayIndex).room + (instead?.nutrition.kcal ?? 0),
      proteinG: left('proteinG'),
      fatG: left('fatG'),
      carbsG: left('carbsG'),
    },
    instead,
    choices,
  };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function partLine(p: Part): string {
  const name = p.food.state === 'cooked' ? `${p.food.name} (cooked)` : p.food.name;
  const servings = p.servings === null ? '' : ` (${plural(p.servings, 'serving', 'servings')})`;
  return `${p.grams} g ${name}${servings}`;
}

export function cardFor(s: Suggestion, ai: boolean, lines?: MixLine[]): SuggestionCard {
  if (s.kind === 'meal') {
    return {
      key: `meal:${s.meal.id}:${s.portions}`,
      title: s.meal.name,
      lines: [plural(s.portions, 'portion', 'portions')],
      total: s.total,
      ai,
      estimateNote: null,
      pick: { kind: 'meal', recipeId: s.meal.id, portions: s.portions },
    };
  }
  const name = mixName(s.parts.map((p) => p.food.name));
  const pickLines: MixLine[] =
    lines ?? s.parts.map((p): SavedLine => ({ ingredientId: p.food.id, name: p.food.name, grams: p.grams }));
  return {
    key: `mix:${s.parts
      .map((p) => `${p.food.id}:${p.grams}`)
      .sort()
      .join('|')}`,
    title: name,
    lines: s.parts.map(partLine),
    total: s.total,
    ai,
    estimateNote: null,
    pick: { kind: 'mix', name, lines: pickLines },
  };
}

export async function suggestFromSaved(
  db: Db,
  userId: string,
  now: Date,
  insteadOf: string | null,
): Promise<SuggestOutcome> {
  const aim = await loadSuggestAim(db, userId, now, insteadOf);
  if (aim === null) return { status: 'incomplete' };
  if (aim.aim.kcalCeiling <= 0) return { status: 'no-room', aim };
  const foods: FoodOption[] = (await listFoods(db, userId)).map((f) => ({
    id: f.id,
    name: f.name,
    state: f.state,
    per100g: f.per100g,
    servingG: f.servingG,
    servingName: f.servingName,
  }));
  const meals = (await listMealOptions(db, userId)).filter((m) => m.needsFixing === 0);
  const found = suggestMeals(aim.aim, foods, meals);
  return { status: 'ok', aim, cards: found.map((s) => cardFor(s, false)) };
}
