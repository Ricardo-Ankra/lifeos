import type { Db } from '@/db/client';
import { weekDays, weekStartOf, logDayFor } from '@/domain/dates';
import { dayOutlook, type Slot } from '@/domain/forecast';
import { MACRO_KEYS } from '@/domain/macros';
import { normaliseName, type Nutrition } from '@/domain/nutrition';
import { fitParts, isMealMix, stepsAround, suggestMeals, type Aim, type FoodOption, type Part, type Suggestion } from '@/domain/suggest';
import { logUnexpected, ValidationError } from './errors';
import { estimateNote } from './food-log';
import { deleteIfUnused, getIngredients, listSavedRefs, per100gOf, type IngredientRow } from './ingredients';
import type { MealServices } from './meal-services';
import { listFoods } from './my-foods';
import { workOutLines } from './work-out';
import { loadWeekPlan, type DayPlan } from './plan';
import { PLAN_CHANGED } from './plan-log';
import { listMealOptions } from './recipes';
import { mixName, type MixLine, type NewLine, type SavedLine, type SuggestionPick } from './suggest-log';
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
  const left = (key: (typeof MACRO_KEYS)[number]) => week.macroTargets[dayIndex][key] - committed[key] + (instead?.nutrition[key] ?? 0);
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
  const notes = [
    ...(p.food.state === 'cooked' ? ['cooked'] : []),
    ...(p.servings === null ? [] : [plural(p.servings, 'serving', 'servings')]),
  ];
  return `${p.grams} g ${p.food.name}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`;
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

type AiPart = { row: IngredientRow; grams: number };

/**
 * Meal ideas from the AI: it picks the foods, lookups give the figures and the app sets the grams.
 * One call asks the AI for ideas and at most one more matches their new foods. Foods the lookups
 * created are deleted again, so an idea reaches My foods only when it is logged.
 */
export async function suggestFromAi(
  db: Db,
  userId: string,
  now: Date,
  insteadOf: string | null,
  services: MealServices,
): Promise<SuggestOutcome> {
  const aim = await loadSuggestAim(db, userId, now, insteadOf);
  if (aim === null) return { status: 'incomplete' };
  if (aim.aim.kcalCeiling <= 0) return { status: 'no-room', aim };
  const refs = await listSavedRefs(db, userId);
  const refIds = new Set(refs.map((r) => r.id));
  let ideas: Awaited<ReturnType<MealServices['ai']['suggest']>> = [];
  try {
    ideas = (await services.ai.suggest(aim.aim, refs)).slice(0, 3);
    const parsed = ideas.flatMap((i) => i.lines);
    const worked = parsed.length === 0 ? [] : await workOutLines(db, userId, parsed, services, refIds);
    const rows = await getIngredients(db, userId, [...new Set(worked.flatMap((w) => (w.ingredient ? [w.ingredient.id] : [])))]);
    const cards: SuggestionCard[] = [];
    let at = 0;
    for (const idea of ideas) {
      const mine = worked.slice(at, at + idea.lines.length);
      at += idea.lines.length;
      const parts: AiPart[] = [];
      for (const w of mine) {
        const row = w.ingredient ? rows.get(w.ingredient.id) : undefined;
        if (!row || w.grams === null) break;
        parts.push({ row, grams: w.grams });
      }
      if (parts.length === 0 || parts.length < mine.length) continue;
      const options: FoodOption[] = parts.map(({ row }) => ({
        id: row.id,
        name: row.name,
        state: row.state,
        per100g: per100gOf(row),
        servingG: null,
        servingName: null,
      }));
      const fit = fitParts(
        aim.aim,
        options.map((food, i) => ({ food, steps: stepsAround(food, parts[i].grams) })),
      );
      if (fit === null || !isMealMix(options)) continue;
      const lines = fit.parts.map((p, i): MixLine => {
        const row = parts[i].row;
        if (refIds.has(row.id)) return { ingredientId: row.id, name: row.name, grams: p.grams } satisfies SavedLine;
        return {
          ingredientId: null,
          name: row.name,
          state: row.state,
          kind: row.kind,
          grams: p.grams,
          per100g: per100gOf(row),
          source: row.source,
          usdaFdcId: row.usdaFdcId,
        } satisfies NewLine;
      });
      const card = cardFor({ kind: 'mix', ...fit }, true, lines);
      const name = idea.name.trim() || card.title;
      cards.push({
        ...card,
        // Prefixed so an idea made of saved foods never shares a key with a saved card.
        key: `ai:${cards.length}:${card.key}`,
        title: name,
        estimateNote: estimateNote(parts.map(({ row }) => ({ name: row.name, source: row.source }))),
        pick: { kind: 'mix', name, lines },
      });
    }
    return { status: 'ok', aim, cards };
  } finally {
    // A failure here is logged and never replaces the real result (or the real error).
    try {
      // Only foods this call's lines could have made: the owner may save others while the AI is busy.
      const mine = new Set(ideas.flatMap((i) => i.lines.map((l) => `${normaliseName(l.name)}|${l.state}`)));
      const after = await listSavedRefs(db, userId);
      for (const r of after) {
        if (!refIds.has(r.id) && mine.has(`${normaliseName(r.name)}|${r.state}`)) await deleteIfUnused(db, userId, r.id);
      }
    } catch (err) {
      logUnexpected('Cleaning up after the AI meal ideas', err);
    }
  }
}
