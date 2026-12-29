import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeTestDbs } from '@/db/test-db';
import { listEaters } from './eaters';
import { ValidationError } from './errors';
import { addFoodEntry } from './food-log';
import { createIngredient, listSavedRefs } from './ingredients';
import { createFakeMealAi } from './meal-ai-fake';
import type { MealServices } from './meal-services';
import { addPlanItems } from './plan';
import { PLAN_CHANGED, skipPlanItem } from './plan-log';
import { saveProfile } from './profile';
import { saveRecipe } from './recipes';
import { addTestRecipe, setGoal, setGoalPace, setup } from './test-helpers';
import { cardFor, loadSuggestAim, suggestFromAi, suggestFromSaved } from './suggest';
import { ingredient } from '@/db/schema';
import { MealAiUnavailableError } from './meal-ai';
import { logSuggestion } from './suggest-log';
import { eq } from 'drizzle-orm';
import { suggestMeals } from '@/domain/suggest';
import { createFakeUsdaClient } from './usda-fake';
import { loadWeekForecast } from './week';
import { addWorkout } from './workouts';

vi.mock('./ingredients', async (importOriginal) => {
  const real = await importOriginal<typeof import('./ingredients')>();
  return { ...real, listSavedRefs: vi.fn(real.listSavedRefs) };
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeTestDbs();
});

// Tuesday 15 Dec 2026, 10:00 in Johannesburg.
const NOW = new Date('2026-12-15T08:00:00Z');
const WEEK = '2026-12-14';
const TODAY = '2026-12-15';
const fake: MealServices = { ai: createFakeMealAi(), usda: createFakeUsdaClient() };

async function world(complete = true) {
  const { db, userId } = await setup();
  if (complete) {
    await saveProfile(
      db,
      userId,
      {
        sex: 'male',
        birthDate: '1990-12-15',
        heightCm: 180,
        startWeightKg: 95,
        ownerFloorKcal: null,
        proteinG: 176,
        fatG: 70,
        carbsG: 190,
        fibreG: null,
        energyUnit: 'kcal',
      },
      NOW,
    );
    await setGoalPace(db, userId, 1);
  }
  return { db, userId };
}

const food = (name: string, kcal: number, proteinG: number, carbsG: number, fatG: number) => ({
  name,
  state: 'cooked' as const,
  kind: 'generic' as const,
  per100g: { kcal, proteinG, carbsG, fatG, fibreG: null },
  source: 'estimate' as const,
});

async function message(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ValidationError) return Object.values(err.fields)[0];
    throw err;
  }
  throw new Error('expected a refusal');
}

describe('loadSuggestAim', () => {
  it('aims at the room and the macros left today', async () => {
    const { db, userId } = await world();
    await addFoodEntry(db, userId, { name: 'Lunch', value: 300, unit: 'kcal', proteinG: 20, carbsG: 30, fatG: 10, day: TODAY }, NOW);
    const aim = await loadSuggestAim(db, userId, NOW, null);
    const week = await loadWeekForecast(db, userId, WEEK, NOW);
    if (!aim || week.status !== 'ok') throw new Error('expected a complete profile');
    expect(aim.aim.proteinG).toBe(156);
    expect(aim.aim.fatG).toBe(60);
    expect(aim.aim.carbsG).toBe(160);
    const today = week.forecast.days[1];
    expect(aim.aim.kcalCeiling).toBe(week.forecast.goalIntake - today.committed);
    expect(aim.instead).toBeNull();
  });

  it('is null while the profile is incomplete', async () => {
    const { db, userId } = await world(false);
    expect(await loadSuggestAim(db, userId, NOW, null)).toBeNull();
    expect(await suggestFromSaved(db, userId, NOW, null)).toEqual({ status: 'incomplete' });
  });

  it('adds a planned meal back when suggesting instead of it', async () => {
    const { db, userId } = await world();
    const [owner] = await listEaters(db, userId);
    const recipeId = await addTestRecipe(db, userId, 'Stew', 600);
    const [dinnerId] = await addPlanItems(db, userId, { recipeId, slot: 'dinner', days: [TODAY], eaterIds: [owner.id] }, NOW);
    const without = await loadSuggestAim(db, userId, NOW, null);
    const withIt = await loadSuggestAim(db, userId, NOW, dinnerId);
    if (!without || !withIt) throw new Error('expected a complete profile');
    expect(withIt.aim.kcalCeiling).toBe(without.aim.kcalCeiling + 600);
    expect(withIt.aim.proteinG).toBe(without.aim.proteinG + 10);
    expect(withIt.choices.map((c) => c.planItemId)).toEqual([dinnerId]);
    expect(withIt.instead?.planItemId).toBe(dinnerId);
  });

  it('refuses an instead-of meal that is no longer planned', async () => {
    const { db, userId } = await world();
    const [owner] = await listEaters(db, userId);
    const recipeId = await addTestRecipe(db, userId, 'Stew', 600);
    const [dinnerId] = await addPlanItems(db, userId, { recipeId, slot: 'dinner', days: [TODAY], eaterIds: [owner.id] }, NOW);
    await skipPlanItem(db, userId, dinnerId, NOW);
    expect(await message(loadSuggestAim(db, userId, NOW, dinnerId))).toBe(PLAN_CHANGED);
  });
});

describe('suggestFromSaved', () => {
  it('says when there is no room', async () => {
    const { db, userId } = await world();
    await addFoodEntry(db, userId, { name: 'Feast', value: 6000, unit: 'kcal', day: TODAY }, NOW);
    const out = await suggestFromSaved(db, userId, NOW, null);
    expect(out.status).toBe('no-room');
  });

  it('builds cards from My foods and saved meals, leaving out meals that need fixing and empty foods', async () => {
    const { db, userId } = await world();
    await createIngredient(db, userId, food('Chicken breast', 165, 31, 0, 3.6));
    await createIngredient(db, userId, food('Basmati rice', 130, 2.7, 28, 0.3));
    await createIngredient(db, userId, food('Water', 0, 0, 0, 0));
    await addTestRecipe(db, userId, 'Stew', 500);
    const broken = await saveRecipe(db, userId, null, { name: 'Broken', portions: 1, text: '200 g chicken breast, salt' }, fake);
    const out = await suggestFromSaved(db, userId, NOW, null);
    if (out.status !== 'ok') throw new Error('expected ok');
    expect(out.cards.length).toBeGreaterThan(0);
    for (const c of out.cards) {
      expect(c.ai).toBe(false);
      expect(c.title).not.toContain('Broken');
      expect(c.title).not.toContain('Water');
      if (c.pick.kind === 'meal') expect(c.pick.recipeId).not.toBe(broken);
      else expect(c.pick.lines.every((l) => l.ingredientId !== null && l.grams > 0)).toBe(true);
    }
    expect(new Set(out.cards.map((c) => c.key)).size).toBe(out.cards.length);
  });

  it('returns no cards for an owner with no saved food', async () => {
    const { db, userId } = await world();
    const out = await suggestFromSaved(db, userId, NOW, null);
    expect(out).toMatchObject({ status: 'ok', cards: [] });
  });
});

describe('cardFor', () => {
  const wrap = { id: 'w', name: 'Wholewheat wrap', state: 'raw' as const, per100g: { kcal: 300, proteinG: 9, carbsG: 50, fatG: 7, fibreG: null }, servingG: 62, servingName: '1 wrap' };
  const chicken = { id: 'c', name: 'Chicken breast', state: 'cooked' as const, per100g: { kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, fibreG: null }, servingG: null, servingName: null };
  const aim = { kcalCeiling: 500, proteinG: 40, fatG: 15, carbsG: 50 };

  it('words a meal card', () => {
    const meal = { id: 'm', name: 'Stew', perPortion: { kcal: 400, proteinG: 30, carbsG: 20, fatG: 10, fibreG: 0, fibreUnknownKcal: 0 } };
    const card = cardFor({ kind: 'meal', meal, portions: 1.25, total: meal.perPortion, score: 0 }, false);
    expect(card).toMatchObject({ title: 'Stew', lines: ['1.25 portions'], key: 'meal:m:1.25', pick: { kind: 'meal', recipeId: 'm', portions: 1.25 } });
    expect(cardFor({ kind: 'meal', meal, portions: 1, total: meal.perPortion, score: 0 }, false).lines).toEqual(['1 portion']);
  });

  it('words a mix card with cooked and serving notes', () => {
    const s = suggestMeals(aim, [wrap, chicken], []).find((x) => x.kind === 'mix' && x.parts.length === 2);
    if (!s || s.kind !== 'mix') throw new Error('expected a two food mix');
    const card = cardFor(s, false);
    expect(card.title).toBe(s.parts.map((p) => p.food.name).join(' and '));
    for (const p of s.parts) {
      const expected = p.food.id === 'c' ? `${p.grams} g Chicken breast (cooked)` : `${p.grams} g Wholewheat wrap (${p.servings} ${p.servings === 1 ? 'serving' : 'servings'})`;
      expect(card.lines).toContain(expected);
    }
    expect(card.pick).toMatchObject({ kind: 'mix', lines: s.parts.map((p) => ({ ingredientId: p.food.id, name: p.food.name, grams: p.grams })) });
  });

  it('shows one bracket for a cooked food with a serving', () => {
    const rice = { id: 'r', name: 'Rice', state: 'cooked' as const, per100g: { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3, fibreG: null }, servingG: 62, servingName: '1 cup' };
    const total = { kcal: 121, proteinG: 2.5, carbsG: 26, fatG: 0.3, fibreG: 0, fibreUnknownKcal: 0 };
    const part = (servings: number) => ({ kind: 'mix' as const, parts: [{ food: rice, grams: Math.round(62 * servings), servings }], total, score: 0 });
    expect(cardFor(part(1.5), false).lines).toEqual(['93 g Rice (cooked, 1.5 servings)']);
    expect(cardFor(part(1), false).lines).toEqual(['62 g Rice (cooked, 1 serving)']);
  });

  it('uses supplied lines for the pick', () => {
    const s = suggestMeals(aim, [chicken], []).find((x) => x.kind === 'mix');
    if (!s || s.kind !== 'mix') throw new Error('expected a mix');
    const lines = [{ ingredientId: 'x', name: 'Other', grams: 1 }];
    expect(cardFor(s, true, lines).pick).toEqual({ kind: 'mix', name: 'Chicken breast', lines });
  });
});

describe('suggestFromAi', () => {
  function counted() {
    const ai = createFakeMealAi();
    const calls = { suggest: 0, resolve: 0, parse: 0 };
    const services: MealServices = {
      usda: fake.usda,
      ai: {
        ...ai,
        suggest: async (...a) => (calls.suggest++, ai.suggest(...a)),
        resolve: async (...a) => (calls.resolve++, ai.resolve(...a)),
        parse: async (...a) => (calls.parse++, ai.parse(...a)),
      },
    };
    return { services, calls };
  }
  const owned = (db: Awaited<ReturnType<typeof world>>['db'], userId: string) =>
    db.select().from(ingredient).where(eq(ingredient.userId, userId));

  it('gives AI cards under the ceiling and leaves no new foods behind', async () => {
    const { db, userId } = await world();
    const { services, calls } = counted();
    const out = await suggestFromAi(db, userId, NOW, null, services);
    if (out.status !== 'ok') throw new Error('expected ok');
    expect(out.cards.length).toBeGreaterThan(0);
    for (const c of out.cards) {
      expect(c.ai).toBe(true);
      expect(c.total.kcal).toBeLessThanOrEqual(out.aim.aim.kcalCeiling);
      expect(c.pick).toMatchObject({ kind: 'mix', name: c.title });
      if (c.pick.kind === 'mix') expect(c.pick.lines.every((l) => l.ingredientId === null)).toBe(true);
    }
    expect(out.cards.map((c) => c.title)).toContain('Chicken and rice');
    expect(await owned(db, userId)).toHaveLength(0);
    expect(calls.suggest).toBe(1);
    expect(calls.resolve).toBeLessThanOrEqual(1);
    expect(calls.parse).toBe(0);
  });

  it('notes estimated foods on the card', async () => {
    const { db, userId } = await world();
    const out = await suggestFromAi(db, userId, NOW, null, { ai: fake.ai, usda: null });
    if (out.status !== 'ok') throw new Error('expected ok');
    expect(out.cards[0].estimateNote).toMatch(/^Estimated: /);
  });

  it('keeps a saved food as a saved line and does not delete it', async () => {
    const { db, userId } = await world();
    const rice = await createIngredient(db, userId, { ...food('basmati rice', 130, 2.7, 28, 0.3) });
    const out = await suggestFromAi(db, userId, NOW, null, fake);
    if (out.status !== 'ok') throw new Error('expected ok');
    const card = out.cards.find((c) => c.title === 'Chicken and rice');
    if (!card || card.pick.kind !== 'mix') throw new Error('expected the rice card');
    expect(card.pick.lines.find((l) => l.name === 'basmati rice')).toMatchObject({ ingredientId: rice.id });
    expect(card.pick.lines.find((l) => l.name === 'chicken breast')).toMatchObject({ ingredientId: null, state: 'cooked' });
    expect(await owned(db, userId)).toHaveLength(1);
  });

  it('a card can be logged, which saves its foods then', async () => {
    const { db, userId } = await world();
    const out = await suggestFromAi(db, userId, NOW, null, fake);
    if (out.status !== 'ok') throw new Error('expected ok');
    await logSuggestion(db, userId, { pick: out.cards[0].pick, insteadOf: null }, NOW);
    expect((await owned(db, userId)).length).toBeGreaterThan(0);
  });

  it('makes no AI call when there is no room', async () => {
    const { db, userId } = await world();
    await addFoodEntry(db, userId, { name: 'Feast', value: 6000, unit: 'kcal', day: TODAY }, NOW);
    const { services, calls } = counted();
    expect((await suggestFromAi(db, userId, NOW, null, services)).status).toBe('no-room');
    expect(calls).toEqual({ suggest: 0, resolve: 0, parse: 0 });
  });

  it('drops an idea with a line that cannot be worked out, and an idea that does not fit', async () => {
    const { db, userId } = await world();
    const base = await createFakeMealAi().suggest({ kcalCeiling: 1, proteinG: 1, fatG: 1, carbsG: 1 }, []);
    const bad = { name: 'Mystery', lines: [{ ...base[1].lines[0], name: 'salt', estimate: null, search: null }] };
    const huge = { name: 'Huge', lines: [{ ...base[1].lines[0], name: 'sugar', grams: 1000, estimate: { kcal: 400, proteinG: 0, carbsG: 100, fatG: 0, fibreG: null } }] };
    const services: MealServices = {
      usda: null,
      ai: { ...fake.ai, suggest: async () => [bad, base[0], huge], resolve: async (items) => items.map((i) => ({ key: i.key, fdcId: null, estimate: null })) },
    };
    const out = await suggestFromAi(db, userId, NOW, null, services);
    if (out.status !== 'ok') throw new Error('expected ok');
    expect(out.cards.map((c) => c.title)).not.toContain('Mystery');
    expect(out.cards.map((c) => c.title)).not.toContain('Huge');
    expect(out.cards.length).toBeGreaterThan(0);
    expect(await owned(db, userId)).toHaveLength(0);
  });

  it('cleans up and rethrows when the AI is down', async () => {
    const { db, userId } = await world();
    const services: MealServices = { usda: fake.usda, ai: { ...fake.ai, suggest: async () => { throw new MealAiUnavailableError(); } } };
    await expect(suggestFromAi(db, userId, NOW, null, services)).rejects.toBeInstanceOf(MealAiUnavailableError);
    expect(await owned(db, userId)).toHaveLength(0);
  });

  it('leaves a food the owner saved while it ran', async () => {
    const { db, userId } = await world();
    const services: MealServices = {
      usda: fake.usda,
      ai: {
        ...fake.ai,
        suggest: async (...a) => {
          await createIngredient(db, userId, food('Saved meanwhile', 100, 5, 10, 2));
          return fake.ai.suggest(...a);
        },
      },
    };
    const out = await suggestFromAi(db, userId, NOW, null, services);
    expect(out.status).toBe('ok');
    expect((await owned(db, userId)).map((r) => r.name)).toEqual(['Saved meanwhile']);
  });

  it('never offers a mostly-fat food on its own', async () => {
    const { db, userId } = await world();
    const base = await fake.ai.suggest({ kcalCeiling: 1, proteinG: 1, fatG: 1, carbsG: 1 }, []);
    const oil = { name: 'Just oil', lines: [{ ...base[0].lines[0], name: 'olive oil', grams: 10, state: 'na' as const, estimate: { kcal: 900, proteinG: 0, carbsG: 0, fatG: 100, fibreG: null } }] };
    const services: MealServices = { usda: null, ai: { ...fake.ai, suggest: async () => [oil, base[0]] } };
    const out = await suggestFromAi(db, userId, NOW, null, services);
    if (out.status !== 'ok') throw new Error('expected ok');
    expect(out.cards.map((c) => c.title)).toEqual(['Chicken and rice']);
  });

  it('never offers two mostly-fat foods in one idea', async () => {
    const { db, userId } = await world();
    const base = await fake.ai.suggest({ kcalCeiling: 1, proteinG: 1, fatG: 1, carbsG: 1 }, []);
    const fat = (name: string, grams: number) => ({
      ...base[0].lines[0],
      name,
      grams,
      state: 'na' as const,
      estimate: { kcal: 800, proteinG: 0, carbsG: 0, fatG: 90, fibreG: null },
    });
    const fats = { name: 'Fats', lines: [fat('olive oil', 10), fat('butter', 10)] };
    const services: MealServices = { usda: null, ai: { ...fake.ai, suggest: async () => [fats, base[0]] } };
    const out = await suggestFromAi(db, userId, NOW, null, services);
    if (out.status !== 'ok') throw new Error('expected ok');
    expect(out.cards.map((c) => c.title)).toEqual(['Chicken and rice']);
  });

  it('prefixes AI card keys so they cannot meet a saved card key', async () => {
    const { db, userId } = await world();
    const out = await suggestFromAi(db, userId, NOW, null, fake);
    if (out.status !== 'ok') throw new Error('expected ok');
    expect(out.cards.length).toBeGreaterThan(0);
    for (const c of out.cards) expect(c.key.startsWith('ai:')).toBe(true);
    expect(new Set(out.cards.map((c) => c.key)).size).toBe(out.cards.length);
  });

  it('returns the cards even when the cleanup fails, and logs it', async () => {
    const { db, userId } = await world();
    const real = (await vi.importActual<typeof import('./ingredients')>('./ingredients')).listSavedRefs;
    vi.mocked(listSavedRefs).mockImplementationOnce(real).mockRejectedValueOnce(new Error('cleanup broke'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await suggestFromAi(db, userId, NOW, null, fake);
    expect(out.status).toBe('ok');
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('Cleaning up after the AI meal ideas failed'));
  });

  it('keeps the AI error when the cleanup fails too', async () => {
    const { db, userId } = await world();
    const real = (await vi.importActual<typeof import('./ingredients')>('./ingredients')).listSavedRefs;
    vi.mocked(listSavedRefs).mockImplementationOnce(real).mockRejectedValueOnce(new Error('cleanup broke'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const services: MealServices = { usda: fake.usda, ai: { ...fake.ai, suggest: async () => { throw new MealAiUnavailableError(); } } };
    await expect(suggestFromAi(db, userId, NOW, null, services)).rejects.toBeInstanceOf(MealAiUnavailableError);
  });

  it('says the profile is incomplete without calling the AI', async () => {
    const { db, userId } = await world(false);
    const { services, calls } = counted();
    expect(await suggestFromAi(db, userId, NOW, null, services)).toEqual({ status: 'incomplete' });
    expect(calls.suggest).toBe(0);
  });
});

it('leaves room and carbs for a workout on a maintenance day', async () => {
  const { db, userId } = await world();
  await setGoal(db, userId, { kind: 'maintenance', paceValue: 0, targetWeightKg: 95 });
  const before = (await loadSuggestAim(db, userId, NOW, null))!.aim;
  await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60, day: TODAY }, NOW);
  const after = (await loadSuggestAim(db, userId, NOW, null))!.aim;
  const net = 600 - (1905 * 1.2) / 24;
  expect(after.kcalCeiling - before.kcalCeiling).toBeCloseTo(net, 6);
  expect(after.carbsG - before.carbsG).toBe(Math.round(net / 4));
  expect(after.proteinG).toBe(before.proteinG);
});
