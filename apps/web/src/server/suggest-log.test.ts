import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, ingredient, planItem, planItemEater, recipe } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { addEater, listEaters } from './eaters';
import { ValidationError } from './errors';
import { addPlanItems, loadWeekPlan } from './plan';
import { PLAN_CHANGED } from './plan-log';
import { FOOD_GONE, logSuggestion, MEAL_GONE, mixName, suggestionInputSchema, undoSuggestion } from './suggest-log';
import { addTestRecipe, setup } from './test-helpers';

afterEach(closeTestDbs);

// Tuesday 15 Dec 2026, 10:00 in Johannesburg.
const NOW = new Date('2026-12-15T08:00:00Z');
const TODAY = '2026-12-15';

describe('mixName', () => {
  it('joins names the way a person would say them', () => {
    expect(mixName(['Chicken'])).toBe('Chicken');
    expect(mixName(['Chicken', 'Rice'])).toBe('Chicken and Rice');
    expect(mixName(['Chicken', 'Rice', 'Broccoli'])).toBe('Chicken, Rice and Broccoli');
  });
});

async function food(db: Db, userId: string, name: string, kcal: number) {
  const [row] = await db
    .insert(ingredient)
    .values({ userId, name, normName: name.toLowerCase(), state: 'raw', kind: 'generic', kcal, proteinG: 20, carbsG: 10, fatG: 5, source: 'usda' })
    .returning({ id: ingredient.id });
  return row.id;
}

async function world() {
  const { db, userId } = await setup();
  const [owner] = await listEaters(db, userId);
  const recipeId = await addTestRecipe(db, userId, 'Stew', 400);
  const plan = async (eaterIds = [owner.id]) =>
    (await addPlanItems(db, userId, { recipeId, slot: 'dinner', days: [TODAY], eaterIds }, NOW))[0];
  const logs = () => db.select().from(foodLog).where(eq(foodLog.userId, userId));
  const planned = async (id: string) => (await db.select().from(planItem).where(eq(planItem.id, id)))[0];
  return { db, userId, owner, recipeId, plan, logs, planned };
}

describe('logSuggestion', () => {
  it('logs a saved meal in quarter portions', async () => {
    const { db, userId, recipeId, logs } = await world();
    const res = await logSuggestion(db, userId, { pick: { kind: 'meal', recipeId, portions: 1.25 }, insteadOf: null }, NOW);
    const rows = await logs();
    expect(rows).toHaveLength(1);
    expect(rows[0].recipeId).toBe(recipeId);
    expect(rows[0].kcal).toBeCloseTo(400 * 1.25, 5);
    expect(res).toMatchObject({ id: rows[0].id, day: TODAY, replaced: null });
  });

  it('logs a mix as typed food with each food’s grams', async () => {
    const { db, userId, logs } = await world();
    const chicken = await food(db, userId, 'Chicken breast', 165);
    const rice = await food(db, userId, 'Basmati rice', 130);
    const pick = {
      kind: 'mix' as const,
      name: mixName(['Chicken breast', 'Basmati rice']),
      lines: [
        { ingredientId: chicken, name: 'Chicken breast', grams: 150 },
        { ingredientId: rice, name: 'Basmati rice', grams: 100 },
      ],
    };
    const res = await logSuggestion(db, userId, { pick, insteadOf: null }, NOW);
    const [row] = await logs();
    expect(row.source).toBe('text');
    expect(row.name).toBe('Chicken breast and Basmati rice');
    expect(row.kcal).toBeCloseTo(165 * 1.5 + 130, 5);
    expect(res.name).toBe('Chicken breast and Basmati rice');
  });

  it('replaces the planned meal in the same transaction', async () => {
    const { db, userId, recipeId, plan, planned } = await world();
    const id = await plan();
    const res = await logSuggestion(db, userId, { pick: { kind: 'meal', recipeId, portions: 1 }, insteadOf: id }, NOW);
    expect((await planned(id)).skipped).toBe(true);
    expect(res.replaced).toBe(id);
    const shown = (await loadWeekPlan(db, userId, '2026-12-14', NOW)).flatMap((d) => d.items).find((i) => i.id === id);
    expect(shown?.status).toBe('skipped');
  });

  it('refuses a second log instead of the same meal', async () => {
    const { db, userId, recipeId, plan, logs } = await world();
    const id = await plan();
    const input = { pick: { kind: 'meal' as const, recipeId, portions: 1 }, insteadOf: id };
    await logSuggestion(db, userId, input, NOW);
    const err = await logSuggestion(db, userId, input, NOW).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.form).toBe(PLAN_CHANGED);
    expect(await logs()).toHaveLength(1);
  });

  it('leaves the plan as it was when the meal is gone', async () => {
    const { db, userId, recipeId, plan, planned, logs } = await world();
    const id = await plan();
    const other = await addTestRecipe(db, userId, 'Soup', 200);
    await db.delete(recipe).where(eq(recipe.id, other));
    const err = await logSuggestion(db, userId, { pick: { kind: 'meal', recipeId: other, portions: 1 }, insteadOf: id }, NOW).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.form).toBe(MEAL_GONE);
    expect((await planned(id)).skipped).toBe(false);
    expect(await logs()).toHaveLength(0);
    expect(recipeId).toBeTruthy();
  });

  it('creates a food for an AI line only when logged', async () => {
    const { db, userId } = await world();
    const before = await db.select().from(ingredient).where(eq(ingredient.userId, userId));
    const pick = {
      kind: 'mix' as const,
      name: 'Greek yoghurt',
      lines: [
        {
          ingredientId: null,
          name: 'Greek yoghurt',
          state: 'raw' as const,
          kind: 'generic' as const,
          grams: 200,
          per100g: { kcal: 60, proteinG: 10, carbsG: 4, fatG: 0.4, fibreG: null },
          source: 'estimate' as const,
          usdaFdcId: null,
        },
      ],
    };
    await logSuggestion(db, userId, { pick, insteadOf: null }, NOW);
    const after = await db.select().from(ingredient).where(eq(ingredient.userId, userId));
    expect(after).toHaveLength(before.length + 1);
  });
});

describe('undoSuggestion', () => {
  it('removes the entry and brings a sole-owner planned meal back', async () => {
    const { db, userId, recipeId, plan, planned, logs } = await world();
    const id = await plan();
    const res = await logSuggestion(db, userId, { pick: { kind: 'meal', recipeId, portions: 1 }, insteadOf: id }, NOW);
    await undoSuggestion(db, userId, { logId: res.id, replaced: res.replaced });
    expect(await logs()).toHaveLength(0);
    expect((await planned(id)).skipped).toBe(false);
    // Undoing twice is fine.
    await undoSuggestion(db, userId, { logId: res.id, replaced: res.replaced });
  });

  it('puts the owner back on a shared planned meal', async () => {
    const { db, userId, owner, recipeId, plan, planned } = await world();
    const kid = await addEater(db, userId, { name: 'Kid', factor: 0.5 });
    const id = await plan([owner.id, kid.id]);
    const res = await logSuggestion(db, userId, { pick: { kind: 'meal', recipeId, portions: 1 }, insteadOf: id }, NOW);
    const links = async () => (await db.select().from(planItemEater).where(eq(planItemEater.planItemId, id))).map((l) => l.eaterId);
    expect(await links()).toEqual([kid.id]);
    await undoSuggestion(db, userId, { logId: res.id, replaced: res.replaced });
    expect((await links()).sort()).toEqual([owner.id, kid.id].sort());
    expect((await planned(id)).skipped).toBe(false);
  });

  it('a repeated undo does not unskip a meal replaced again since', async () => {
    const { db, userId, recipeId, plan, planned, logs } = await world();
    const id = await plan();
    const pick = { kind: 'meal' as const, recipeId, portions: 1 };
    const s1 = await logSuggestion(db, userId, { pick, insteadOf: id }, NOW);
    await undoSuggestion(db, userId, { logId: s1.id, replaced: s1.replaced });
    const s2 = await logSuggestion(db, userId, { pick, insteadOf: id }, NOW);
    await undoSuggestion(db, userId, { logId: s1.id, replaced: s1.replaced });
    expect((await planned(id)).skipped).toBe(true);
    expect((await logs()).map((r) => r.id)).toEqual([s2.id]);
  });
});

describe('logSuggestion with a saved food that is gone', () => {
  it('says the food is gone, not that something changed', async () => {
    const { db, userId, logs } = await world();
    const pick = { kind: 'mix' as const, name: 'Rice', lines: [{ ingredientId: crypto.randomUUID(), name: 'Rice', grams: 100 }] };
    const err = await logSuggestion(db, userId, { pick, insteadOf: null }, NOW).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fields.form).toBe(FOOD_GONE);
    expect(await logs()).toHaveLength(0);
  });
});

describe('suggestionInputSchema', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const mix = (lines: unknown[], name = 'Rice') => ({ pick: { kind: 'mix', name, lines }, insteadOf: null });
  const saved = { ingredientId: id, name: 'Rice', grams: 100 };
  const made = {
    ingredientId: null,
    name: 'Yoghurt',
    state: 'raw',
    kind: 'generic',
    grams: 200,
    per100g: { kcal: 60, proteinG: 10, carbsG: 4, fatG: 0.4, fibreG: null },
    source: 'estimate',
    usdaFdcId: null,
  };

  it('accepts a meal, a saved line and a new line', () => {
    expect(suggestionInputSchema.safeParse({ pick: { kind: 'meal', recipeId: id, portions: 1.25 }, insteadOf: id }).success).toBe(true);
    expect(suggestionInputSchema.safeParse(mix([saved, made])).success).toBe(true);
  });

  it('takes a new line with no fibre, or an odd one, as not known', () => {
    const { fibreG: _, ...figures } = made.per100g;
    for (const [per100g, want] of [
      [figures, null],
      [{ ...figures, fibreG: null }, null],
      [{ ...figures, fibreG: 140 }, null],
      [{ ...figures, fibreG: 2.6 }, 2.6],
    ] as const) {
      const parsed = suggestionInputSchema.safeParse(mix([{ ...made, per100g }]));
      expect(parsed.success).toBe(true);
      expect(parsed.data).toMatchObject({ pick: { lines: [{ per100g: { kcal: 60, fibreG: want } }] } });
    }
  });

  it('cuts a long mix or line name to 200 characters instead of refusing it', () => {
    const parsed = suggestionInputSchema.safeParse(mix([{ ...made, name: 'y'.repeat(250) }], 'x'.repeat(250)));
    expect(parsed.success).toBe(true);
    if (!parsed.success || parsed.data.pick.kind !== 'mix') throw new Error('expected a mix');
    expect(parsed.data.pick.name).toBe('x'.repeat(200));
    expect(parsed.data.pick.lines[0].name).toBe('y'.repeat(200));
  });

  it('refuses malformed bodies', () => {
    for (const bad of [
      null,
      {},
      { pick: { kind: 'mix', name: 'x' }, insteadOf: null },
      mix([]),
      mix([{ ...saved, grams: -5 }]),
      mix([{ ...saved, grams: 5001 }]),
      mix([{ ...made, source: 'guess' }]),
      mix([{ ...made, per100g: { kcal: 1 } }]),
      mix([{ ...saved, ingredientId: 'nope' }]),
      mix([{ ...saved, name: 'x'.repeat(2001) }]),
      mix([saved], 'x'.repeat(2001)),
      { pick: { kind: 'meal', recipeId: id, portions: 0 }, insteadOf: null },
      { pick: { kind: 'meal', recipeId: id, portions: 1 }, insteadOf: 'nope' },
    ]) {
      expect(suggestionInputSchema.safeParse(bad).success).toBe(false);
    }
  });
});
