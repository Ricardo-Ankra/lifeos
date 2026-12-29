import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { logDayFor } from '@/domain/dates';
import { typedValue } from '@/components/entry-state';
import { foodLogLine, ingredient } from '@/db/schema';
import { createIngredient, saveLabelFood } from './ingredients';
import { createFakeMealAi } from './meal-ai-fake';
import type { MealServices } from './meal-services';
import { deleteRecipe, getRecipe, saveRecipe } from './recipes';
import { createFakeUsdaClient } from './usda-fake';
import {
  addFoodEntry,
  deleteFoodEntry,
  estimateNote,
  listFood,
  logLabel,
  logRecipe,
  logTyped,
  NotFoundError,
  updateFoodEntry,
  updateFoodLines,
  ValidationError,
} from './food-log';
import { addFibreRecipe, addOtherUser, BEANS_AND_WRAP, setup } from './test-helpers';

const now = new Date('2026-12-16T13:00:00Z');

describe('food log', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  it('defaults the day to the previous day at 01:00 on a Monday', async () => {
    const { day } = await addFoodEntry(
      db,
      userId,
      { name: 'Toast', value: 300, unit: 'kcal' },
      new Date('2026-12-13T23:00:00Z'),
    );
    expect(day).toBe('2026-12-13');
  });

  it('returns the name and kcal of the stored row', async () => {
    const entry = await addFoodEntry(db, userId, { name: ' Toast ', value: 120, unit: 'kcal' }, now);
    expect(entry).toMatchObject({ name: 'Toast', kcal: 120 });
  });

  it('kJ round trip', async () => {
    const { id } = await addFoodEntry(db, userId, { name: 'Yoghurt', value: 1250, unit: 'kj' }, now);
    const [row] = await listFood(db, userId, logDayFor(now));
    expect(row.kcal).toBeCloseTo(298.757, 2);
    expect(row.enteredValue).toBe(1250);
    expect(row.enteredUnit).toBe('kj');
    await updateFoodEntry(db, userId, id, { name: 'Yoghurt', value: 1250, unit: 'kj', day: row.day });
    const [again] = await listFood(db, userId, row.day);
    expect(again.enteredValue).toBe(1250);
    expect(again.kcal).toBeCloseTo(298.757, 2);
  });

  it('rejects 0 kcal and 10,001 kcal', async () => {
    for (const value of [0, 10_001]) {
      const err = await addFoodEntry(db, userId, { name: 'X', value, unit: 'kcal' }, now).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fields.value).toBeDefined();
    }
    // 10,000 kcal is allowed; the kJ equivalent of 10,001 kcal is not.
    await addFoodEntry(db, userId, { name: 'X', value: 10_000, unit: 'kcal' }, now);
    await expect(
      addFoodEntry(db, userId, { name: 'X', value: 41_850, unit: 'kj' }, now),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects a day more than 7 days ahead and out-of-range macros', async () => {
    const err = await addFoodEntry(
      db,
      userId,
      { name: 'X', value: 100, unit: 'kcal', day: '2026-12-24', proteinG: 1001 },
      now,
    ).catch((e) => e);
    expect(Object.keys(err.fields).sort()).toEqual(['day', 'proteinG']);
    await addFoodEntry(db, userId, { name: 'X', value: 100, unit: 'kcal', day: '2026-12-23' }, now);
  });

  it('rejects updating an entry to a day 8 days ahead', async () => {
    const { id, day } = await addFoodEntry(db, userId, { name: 'Toast', value: 300, unit: 'kcal' }, now);
    const err = await updateFoodEntry(
      db,
      userId,
      id,
      { name: 'Toast', value: 300, unit: 'kcal', day: '2026-12-24' },
      now,
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.day).toBeDefined();
    expect((await listFood(db, userId, day))[0].day).toBe(day);
  });

  it('treats a malformed id as not found', async () => {
    await expect(deleteFoodEntry(db, userId, 'not-a-uuid')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('stores macros and updates the entry', async () => {
    const { id, day } = await addFoodEntry(
      db,
      userId,
      { name: 'Eggs', value: 200, unit: 'kcal', proteinG: 14 },
      now,
    );
    await updateFoodEntry(db, userId, id, { name: 'Eggs x3', value: 300, unit: 'kcal', day });
    const [row] = await listFood(db, userId, day);
    expect(row.name).toBe('Eggs x3');
    expect(row.kcal).toBe(300);
    expect(row.proteinG).toBeNull();
  });

  it('will not touch another user\'s entry', async () => {
    const other = await addOtherUser(db);
    const { id, day } = await addFoodEntry(db, userId, { name: 'Toast', value: 300, unit: 'kcal' }, now);
    await expect(deleteFoodEntry(db, other, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      updateFoodEntry(db, other, id, { name: 'Hacked', value: 1, unit: 'kcal', day }),
    ).rejects.toBeInstanceOf(NotFoundError);
    const [row] = await listFood(db, userId, day);
    expect(row.name).toBe('Toast');
    await deleteFoodEntry(db, userId, id);
    expect(await listFood(db, userId, day)).toEqual([]);
  });
});

describe('logging from recipes and typed food', () => {
  let db: Db;
  let userId: string;
  const services: MealServices = { ai: createFakeMealAi(), usda: createFakeUsdaClient() };
  const TEXT = '200 g chicken breast, 100 g basmati rice, 40 g sweet chilli sauce';
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  const makeRecipe = () => saveRecipe(db, userId, null, { name: 'Chicken rice', portions: 2, text: TEXT }, services);

  it('logs a recipe portion', async () => {
    const recipeId = await makeRecipe();
    const { id, day, name, kcal } = await logRecipe(db, userId, { recipeId, portions: 1.5 }, now);
    const [row] = (await listFood(db, userId, day)).filter((r) => r.id === id);
    expect({ name, kcal }).toEqual({ name: row.name, kcal: row.kcal });
    expect(row.kcal).toBeCloseTo(507.75, 5);
    expect(row.name).toBe('Chicken rice, 1.5 portions');
    expect(row.source).toBe('recipe');
    expect(row.recipeId).toBe(recipeId);
    expect(row.isEstimate).toBe(true);
    expect(row.sourceNote).toBe('Estimated: sweet chilli sauce.');
    expect(row.enteredUnit).toBe('kcal');
    // Rounded to one decimal, so the edit form never shows 507.75000000000006.
    expect(row.enteredValue).toBe(507.8);
  });

  it('keeps the recipe name for 1 portion', async () => {
    const recipeId = await makeRecipe();
    const { id, day } = await logRecipe(db, userId, { recipeId, portions: 1 }, now);
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    expect(row?.name).toBe('Chicken rice');
  });

  it('logs 0.3 and 1.2 portions', async () => {
    const recipeId = await makeRecipe();
    for (const portions of [0.3, 1.2]) {
      const { id, day } = await logRecipe(db, userId, { recipeId, portions }, now);
      const row = (await listFood(db, userId, day)).find((r) => r.id === id);
      expect(row?.kcal).toBeCloseTo(338.5 * portions, 5);
    }
  });

  it('logs quarter portions', async () => {
    const recipeId = await makeRecipe();
    const { kcal } = await logRecipe(db, userId, { recipeId, portions: 1.25 }, now);
    expect(kcal).toBeCloseTo(338.5 * 1.25, 5);
  });

  it('rejects 0.33, 0, 0.05 and 10.1 portions', async () => {
    const recipeId = await makeRecipe();
    for (const portions of [0.33, 0, 0.05, 10.1]) {
      const err = await logRecipe(db, userId, { recipeId, portions }, now).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fields.portions).toBe('Choose 0.1 to 10 portions.');
    }
  });

  it('refuses a recipe log above 10,000 kcal', async () => {
    const big = await saveRecipe(
      db,
      userId,
      null,
      { name: 'Big', portions: 1, text: '600 g chicken breast, 400 g basmati rice' },
      services,
    );
    const per = (await getRecipe(db, userId, big)).perPortion.kcal;
    expect(per).toBeGreaterThan(1428.6);
    const err = await logRecipe(db, userId, { recipeId: big, portions: Math.ceil(10_000 / per) + 1 }, now).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.portions).toBe('That is more than one entry can hold. Log fewer portions.');
    expect(await listFood(db, userId, logDayFor(now))).toEqual([]);
  });

  it("will not log another owner's recipe", async () => {
    const recipeId = await makeRecipe();
    const other = await addOtherUser(db);
    await expect(logRecipe(db, other, { recipeId, portions: 1 }, now)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("logs in kcal, shows in the owner's unit", async () => {
    const recipeId = await makeRecipe();
    const { id, day } = await logRecipe(db, userId, { recipeId, portions: 1 }, now);
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    if (!row) throw new Error('missing');
    expect(row.enteredUnit).toBe('kcal');
    expect(typedValue(row, 'kj')).toBe(String(Math.round(row.kcal * 4.184)));
  });

  it('editing keeps the recipe link, estimate flag and note', async () => {
    const recipeId = await makeRecipe();
    const { id, day } = await logRecipe(db, userId, { recipeId, portions: 1 }, now);
    await updateFoodEntry(db, userId, id, { name: 'Chicken rice, smaller', value: 300, unit: 'kcal', day });
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    expect(row?.recipeId).toBe(recipeId);
    expect(row?.isEstimate).toBe(true);
    expect(row?.sourceNote).toBe('Estimated: sweet chilli sauce.');
    expect(row?.kcal).toBe(300);
  });

  it('deleting the recipe keeps the entry', async () => {
    const recipeId = await makeRecipe();
    const { id, day } = await logRecipe(db, userId, { recipeId, portions: 1 }, now);
    await deleteRecipe(db, userId, recipeId);
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    expect(row?.recipeId).toBeNull();
    expect(row?.kcal).toBeCloseTo(338.5, 5);
  });

  it('uses the given day and refuses one too far ahead', async () => {
    const recipeId = await makeRecipe();
    const { day } = await logRecipe(db, userId, { recipeId, portions: 1, day: '2026-12-10' }, now);
    expect(day).toBe('2026-12-10');
    const err = await logRecipe(db, userId, { recipeId, portions: 1, day: '2027-02-01' }, now).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.day).toBeDefined();
  });

  const food = (name: string, kcal: number, source: 'usda' | 'estimate' = 'usda', fibreG: number | null = null) =>
    createIngredient(db, userId, {
      name,
      state: 'raw',
      kind: 'generic',
      per100g: { kcal, proteinG: 10, carbsG: 20, fatG: 5, fibreG },
      source,
    });

  it('logs typed food from stored values', async () => {
    const egg = await food('egg', 143);
    const bread = await food('bread', 252);
    const { id, day, name, kcal } = await logTyped(
      db,
      userId,
      {
        text: ' 1 egg and a slice of bread ',
        lines: [
          { name: 'egg', grams: 100, ingredientId: egg.id },
          { name: 'bread', grams: 50, ingredientId: bread.id },
        ],
      },
      now,
    );
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    expect(row?.kcal).toBeCloseTo(269, 5);
    expect(row?.proteinG).toBeCloseTo(15, 5);
    expect(row?.name).toBe('1 egg and a slice of bread');
    expect(name).toBe('1 egg and a slice of bread');
    expect(kcal).toBeCloseTo(269, 5);
    expect(row?.source).toBe('text');
    expect(row?.isEstimate).toBe(false);
    expect(row?.enteredUnit).toBe('kcal');
    expect(row?.enteredValue).toBe(row?.kcal);
  });

  it('rounds the typed entered value to one decimal and keeps kcal exact', async () => {
    const egg = await food('egg', 143);
    const { id, day } = await logTyped(db, userId, { text: 'egg', lines: [{ name: 'egg', grams: 33.3, ingredientId: egg.id }] }, now);
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    expect(row?.kcal).toBeCloseTo(47.619, 5);
    expect(row?.enteredValue).toBe(47.6);
  });

  it('flags typed food with an estimated ingredient', async () => {
    const sauce = await food('sauce', 200, 'estimate');
    const { id, day } = await logTyped(
      db,
      userId,
      { text: 'sauce', lines: [{ name: 'sauce', grams: 10, ingredientId: sauce.id }] },
      now,
    );
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    expect(row?.isEstimate).toBe(true);
    expect(row?.sourceNote).toBe('Estimated: sauce.');
  });

  it('flags typed food with a guessed amount, even when its figures are exact', async () => {
    const milk = await food('milk', 61);
    const egg = await food('egg', 143);
    const { id, day } = await logTyped(
      db,
      userId,
      {
        text: 'milk, 2 egg',
        lines: [
          { name: 'milk', grams: 40, ingredientId: milk.id, amountGuessed: true },
          { name: 'egg', grams: 100, ingredientId: egg.id, amountGuessed: false },
        ],
      },
      now,
    );
    const row = (await listFood(db, userId, day)).find((r) => r.id === id);
    expect(row?.isEstimate).toBe(true);
    expect(row?.sourceNote).toBe('Estimated: milk.');
  });

  it("typed food with another owner's ingredient is refused", async () => {
    const other = await addOtherUser(db);
    const theirs = await createIngredient(db, other, {
      name: 'egg',
      state: 'raw',
      kind: 'generic',
      per100g: { kcal: 143, proteinG: 13, carbsG: 1, fatG: 10, fibreG: null },
      source: 'usda',
    });
    const err = await logTyped(
      db,
      userId,
      { text: 'egg', lines: [{ name: 'egg', grams: 100, ingredientId: theirs.id }] },
      now,
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.form).toBe('Something changed. Work it out again.');
  });

  it('refuses typed food above 10,000 kcal', async () => {
    const oil = await food('oil', 900);
    const line = { name: 'oil', grams: 4000, ingredientId: oil.id };
    const err = await logTyped(db, userId, { text: 'oil', lines: [line, line, line] }, now).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.form).toBe('That is more than one entry can hold. Split it into smaller entries.');
    expect(await listFood(db, userId, logDayFor(now))).toEqual([]);
  });

  it('validates typed food input', async () => {
    const egg = await food('egg', 143);
    const line = { name: 'egg', grams: 100, ingredientId: egg.id };
    const cases: [Parameters<typeof logTyped>[2], string, string][] = [
      [{ text: '  ', lines: [line] }, 'text', 'Type what you ate.'],
      [{ text: 'egg', lines: [] }, 'form', 'Nothing to log yet. Work it out first.'],
      [{ text: 'egg', lines: Array.from({ length: 41 }, () => line) }, 'form', 'Keep it to 40 ingredients.'],
      [{ text: 'egg', lines: [{ ...line, grams: 0 }] }, 'form', 'Every line needs grams above 0, up to 5,000.'],
      [{ text: 'egg', lines: [{ ...line, grams: 5001 }] }, 'form', 'Every line needs grams above 0, up to 5,000.'],
      [{ text: 'egg', lines: [{ ...line, grams: NaN }] }, 'form', 'Every line needs grams above 0, up to 5,000.'],
    ];
    for (const [input, field, message] of cases) {
      const err = await logTyped(db, userId, input, now).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fields[field]).toBe(message);
    }
  });

  it('writes estimate notes', () => {
    expect(estimateNote([{ name: 'a', source: 'usda' }])).toBeNull();
    expect(estimateNote([])).toBeNull();
    expect(
      estimateNote([
        { name: 'a', source: 'estimate' },
        { name: 'b', source: null },
        { name: 'c', source: 'estimate' },
      ]),
    ).toBe('Estimated: a, c. Not counted: b.');
  });
  describe('logLabel', () => {
    const label = { value: 1630, unit: 'kj' as const, proteinG: 10, carbsG: 60, fatG: 8 };

    it('logs the label figures scaled to the grams eaten', async () => {
      const { id, name, kcal } = await logLabel(db, userId, { name: 'Test muesli', label, grams: 90 }, now);
      const [row] = (await listFood(db, userId, logDayFor(now))).filter((e) => e.id === id);
      expect({ name, kcal }).toEqual({ name: 'Test muesli, 90 g', kcal: row.kcal });
      expect(row.name).toBe('Test muesli, 90 g');
      expect(row.kcal).toBeCloseTo(350.6, 1);
      expect(row.proteinG).toBeCloseTo(9);
      expect(row.isEstimate).toBe(false);
    });

    it('saves the product as a label food', async () => {
      await logLabel(db, userId, { name: 'Test muesli', label, grams: 90 }, now);
      const rows = await db.select().from(ingredient);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ source: 'label', kind: 'packaged', state: 'na' });
      expect(rows[0].kcal).toBeCloseTo(389.6, 1);
    });

    it('writes nothing when grams fail, and nothing when the name is blank', async () => {
      await expect(logLabel(db, userId, { name: 'Test muesli', label, grams: 0 }, now)).rejects.toBeInstanceOf(ValidationError);
      await expect(logLabel(db, userId, { name: '  ', label, grams: 90 }, now)).rejects.toSatisfy(
        (e) => e instanceof ValidationError && 'name' in e.fields,
      );
      expect(await db.select().from(ingredient)).toHaveLength(0);
      expect(await listFood(db, userId, logDayFor(now))).toHaveLength(0);
    });

    it('refuses a total too big to edit, and writes nothing', async () => {
      const rich = { value: 500, unit: 'kcal' as const, proteinG: 10, carbsG: 40, fatG: 40 };
      await expect(logLabel(db, userId, { name: 'Lard', label: rich, grams: 3000 }, now)).rejects.toSatisfy(
        (e) => e instanceof ValidationError && e.fields.form === 'That is more than one entry can hold. Split it into smaller entries.',
      );
      expect(await db.select().from(ingredient)).toHaveLength(0);
    });

    it('stores the serving on the saved food', async () => {
      await logLabel(db, userId, { name: 'Test muesli', label, grams: 90, serving: { servingG: 45, servingName: '1 cup' } }, now);
      const rows = await db.select().from(ingredient);
      expect(rows[0]).toMatchObject({ servingG: 45, servingName: '1 cup' });
    });

    it('writes neither food nor entry when the serving fails', async () => {
      await expect(
        logLabel(db, userId, { name: 'Test muesli', label, grams: 90, serving: { servingG: -1, servingName: null } }, now),
      ).rejects.toSatisfy((e) => e instanceof ValidationError && 'servingG' in e.fields);
      expect(await db.select().from(ingredient)).toHaveLength(0);
      expect(await listFood(db, userId, logDayFor(now))).toHaveLength(0);
    });

    it('rejects 0 g and 5001 g', async () => {
      for (const grams of [0, 5001]) {
        await expect(logLabel(db, userId, { name: 'x', label, grams }, now)).rejects.toSatisfy(
          (e) => e instanceof ValidationError && 'grams' in e.fields,
        );
      }
    });
  });
  describe('changing amounts after logging', () => {
    const yoghurtAndBerries = async () => {
      const yoghurt = await food('greek yoghurt', 60);
      const berries = await food('blueberries', 57);
      const { id, day } = await logTyped(
        db,
        userId,
        {
          text: 'Greek yoghurt with blueberries',
          lines: [
            { name: 'greek yoghurt', grams: 150, ingredientId: yoghurt.id },
            { name: 'blueberries', grams: 50, ingredientId: berries.id, amountGuessed: true },
          ],
        },
        now,
      );
      const entry = (await listFood(db, userId, day)).find((r) => r.id === id);
      if (!entry) throw new Error('not logged');
      return entry;
    };

    it('keeps each food and its grams with a typed entry', async () => {
      const entry = await yoghurtAndBerries();
      expect(entry.lines.map((l) => [l.name, l.grams, l.amountGuessed])).toEqual([
        ['greek yoghurt', 150, false],
        ['blueberries', 50, true],
      ]);
      expect(entry.lines[1].per100g).toEqual({ kcal: 57, proteinG: 10, carbsG: 20, fatG: 5, fibreG: null });
      expect(entry.lines[0].source).toBe('usda');
    });

    it('works the total out again when an amount changes', async () => {
      const entry = await yoghurtAndBerries();
      const [yoghurt, berries] = entry.lines;
      await updateFoodLines(
        db,
        userId,
        entry.id,
        { name: entry.name, day: entry.day, lines: [{ id: yoghurt.id, grams: 150 }, { id: berries.id, grams: 100 }] },
        now,
      );
      const row = (await listFood(db, userId, entry.day)).find((r) => r.id === entry.id);
      expect(row?.kcal).toBeCloseTo(90 + 57, 5);
      expect(row?.proteinG).toBeCloseTo(25, 5);
      expect(row?.enteredValue).toBe(147);
      expect(row?.lines.map((l) => l.grams)).toEqual([150, 100]);
      // The guessed amount was set by the owner, so nothing is an estimate any more.
      expect(row?.lines[1].amountGuessed).toBe(false);
      expect(row?.isEstimate).toBe(false);
      expect(row?.sourceNote).toBeNull();
    });

    it('keeps a guessed amount a guess when it is left alone', async () => {
      const entry = await yoghurtAndBerries();
      const [yoghurt, berries] = entry.lines;
      await updateFoodLines(
        db,
        userId,
        entry.id,
        { name: 'Breakfast bowl', day: entry.day, lines: [{ id: yoghurt.id, grams: 200 }, { id: berries.id, grams: 50 }] },
        now,
      );
      const row = (await listFood(db, userId, entry.day)).find((r) => r.id === entry.id);
      expect(row?.name).toBe('Breakfast bowl');
      expect(row?.isEstimate).toBe(true);
      expect(row?.sourceNote).toBe('Estimated: blueberries.');
    });

    it('removes a food left out, and can move the entry to another day', async () => {
      const entry = await yoghurtAndBerries();
      const [yoghurt] = entry.lines;
      await updateFoodLines(db, userId, entry.id, { name: entry.name, day: '2026-12-15', lines: [{ id: yoghurt.id, grams: 150 }] }, now);
      expect(await listFood(db, userId, entry.day)).toHaveLength(0);
      const [row] = await listFood(db, userId, '2026-12-15');
      expect(row.kcal).toBeCloseTo(90, 5);
      expect(row.lines.map((l) => l.name)).toEqual(['greek yoghurt']);
      expect(await db.select().from(foodLogLine)).toHaveLength(1);
    });

    it('refuses no foods, bad grams, and a line from another entry', async () => {
      const entry = await yoghurtAndBerries();
      const other = await yoghurtAndBerries();
      const [yoghurt, berries] = entry.lines;
      const base = { name: entry.name, day: entry.day };
      const fails = (lines: { id: string; grams: number }[]) => updateFoodLines(db, userId, entry.id, { ...base, lines }, now).catch((e) => e);
      expect((await fails([])).fields.form).toMatch(/at least one food/);
      const bad = await fails([{ id: yoghurt.id, grams: 0 }, { id: berries.id, grams: 5001 }]);
      expect(bad.fields).toEqual({
        [`grams-${yoghurt.id}`]: 'Enter grams above 0, up to 5,000.',
        [`grams-${berries.id}`]: 'Enter grams above 0, up to 5,000.',
      });
      expect((await fails([{ id: other.lines[0].id, grams: 10 }])).fields.form).toMatch(/changed elsewhere/);
      expect((await fails([{ id: yoghurt.id, grams: 10 }, { id: yoghurt.id, grams: 10 }])).fields.form).toMatch(/changed elsewhere/);
      const row = (await listFood(db, userId, entry.day)).find((r) => r.id === entry.id);
      expect(row?.lines.map((l) => l.grams)).toEqual([150, 50]);
    });

    it("cannot change another owner's entry", async () => {
      const entry = await yoghurtAndBerries();
      const other = await addOtherUser(db);
      const lines = entry.lines.map((l) => ({ id: l.id, grams: 10 }));
      await expect(updateFoodLines(db, other, entry.id, { name: 'x', day: entry.day, lines }, now)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('drops the foods when the total is typed by hand', async () => {
      const entry = await yoghurtAndBerries();
      await updateFoodEntry(db, userId, entry.id, { name: entry.name, value: 200, unit: 'kcal', day: entry.day }, now);
      const row = (await listFood(db, userId, entry.day)).find((r) => r.id === entry.id);
      expect(row?.kcal).toBe(200);
      expect(row?.lines).toEqual([]);
    });

    it('deletes the foods with their entry', async () => {
      const entry = await yoghurtAndBerries();
      await deleteFoodEntry(db, userId, entry.id);
      expect(await db.select().from(foodLogLine)).toHaveLength(0);
    });

    it('keeps the grams of a label entry, and renames it to the new amount', async () => {
      const label = { value: 400, unit: 'kcal' as const, proteinG: 10, carbsG: 60, fatG: 8 };
      const { id, day } = await logLabel(db, userId, { name: 'Test muesli', label, grams: 90 }, now);
      const [row] = (await listFood(db, userId, day)).filter((e) => e.id === id);
      expect(row.lines).toMatchObject([{ name: 'Test muesli', grams: 90, source: 'label' }]);
      await updateFoodLines(db, userId, id, { name: row.name, day, lines: [{ id: row.lines[0].id, grams: 45 }] }, now);
      const [after] = await listFood(db, userId, day);
      expect(after.name).toBe('Test muesli, 45 g');
      expect(after.kcal).toBeCloseTo(180, 5);
    });
  });

  describe('fibre', () => {
    const entryOf = async (id: string, day = logDayFor(now)) => {
      const row = (await listFood(db, userId, day)).find((e) => e.id === id);
      if (!row) throw new Error('No such entry');
      return row;
    };
    const beansAndWrap = async () => {
      const beans = await food('beans', 127, 'usda', 7.4);
      const wrap = await food('wrap', 110);
      const { id } = await logTyped(
        db,
        userId,
        {
          text: 'beans and a wrap',
          lines: [
            { name: 'beans', grams: 200, ingredientId: beans.id },
            { name: 'wrap', grams: 100, ingredientId: wrap.id },
          ],
        },
        now,
      );
      return { beans, entry: await entryOf(id) };
    };

    it("typed food keeps what is known, what is not, and each food's figure", async () => {
      const { entry } = await beansAndWrap();
      expect(entry).toMatchObject({ kcal: 364, fibreUnknownKcal: 110 });
      expect(entry.fibreG).toBeCloseTo(14.8, 9);
      expect(entry.lines.map((l) => l.per100g.fibreG)).toEqual([7.4, null]);
    });

    it("a meal's portion scales both, and one with no figures at all is not known", async () => {
      const meal = await addFibreRecipe(db, userId, 'Bean wrap', 2, BEANS_AND_WRAP);
      const { id } = await logRecipe(db, userId, { recipeId: meal, portions: 1 }, now);
      const entry = await entryOf(id);
      expect(entry.fibreG).toBeCloseTo(7.4, 9);
      expect(entry.fibreUnknownKcal).toBeCloseTo(55, 9);
      const plain = await addFibreRecipe(db, userId, 'Plain wrap', 1, [{ name: 'other wrap', grams: 71.7, kcal: 110, fibreG: null }]);
      const bite = await logRecipe(db, userId, { recipeId: plain, portions: 0.3 }, now);
      expect(await entryOf(bite.id)).toMatchObject({ fibreG: null, fibreUnknownKcal: 0 });
    });

    it('a rescanned label with a blank box logs the figure the food kept', async () => {
      const label = { value: 400, unit: 'kcal' as const, proteinG: 10, carbsG: 50, fatG: 5 };
      await saveLabelFood(db, userId, 'Muesli', { ...label, fibreG: 10 });
      const { id } = await logLabel(db, userId, { name: 'Muesli', label: { ...label, fibreG: null }, grams: 50 }, now);
      const entry = await entryOf(id);
      expect(entry).toMatchObject({ fibreG: 5, fibreUnknownKcal: 0 });
      expect(entry.lines[0].per100g.fibreG).toBe(10);
    });

    it("new amounts use the entry's own figures, not the saved food's", async () => {
      const { beans, entry } = await beansAndWrap();
      await db.update(ingredient).set({ fibreG: 1 }).where(eq(ingredient.id, beans.id));
      const lines = [{ id: entry.lines[0].id, grams: 100 }];
      await updateFoodLines(db, userId, entry.id, { name: entry.name, day: entry.day, lines }, now);
      expect(await entryOf(entry.id)).toMatchObject({ fibreG: 7.4, fibreUnknownKcal: 0 });
    });

    it('a typed total takes fibre with or without macros, and refuses more than 1,000 g', async () => {
      const base = { name: 'Bran', value: 200, unit: 'kcal' as const };
      const typed = await addFoodEntry(db, userId, { ...base, fibreG: 6 }, now);
      expect(await entryOf(typed.id)).toMatchObject({ fibreG: 6, fibreUnknownKcal: 0, proteinG: null });
      const without = await addFoodEntry(db, userId, base, now);
      expect(await entryOf(without.id)).toMatchObject({ fibreG: null, fibreUnknownKcal: 0 });
      const err = await addFoodEntry(db, userId, { ...base, fibreG: 1001 }, now).catch((e) => e);
      expect(err.fields).toEqual({ fibreG: 'Fibre must be from 0 to 1,000 g.' });
    });

    it("editing a total follows the box, and another owner's entry is still not found", async () => {
      const { entry } = await beansAndWrap();
      const edit = { name: entry.name, value: 500, unit: 'kcal' as const, day: entry.day };
      await updateFoodEntry(db, userId, entry.id, { ...edit, fibreG: 14.8 }, now);
      const kept = await entryOf(entry.id);
      expect(kept).toMatchObject({ kcal: 500, fibreUnknownKcal: 110 });
      expect(kept.fibreG).toBeCloseTo(14.8, 9);
      await updateFoodEntry(db, userId, entry.id, { ...edit, fibreG: null }, now);
      expect(await entryOf(entry.id)).toMatchObject({ fibreG: null, fibreUnknownKcal: 0 });
      const other = await addOtherUser(db);
      await expect(updateFoodEntry(db, other, entry.id, edit, now)).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
