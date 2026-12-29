import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, recipe, recipeLine } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { NotFoundError, ValidationError } from './errors';
import { logRecipe } from './food-log';
import { createIngredient } from './ingredients';
import { MealAiUnavailableError } from './meal-ai';
import { createFakeMealAi } from './meal-ai-fake';
import type { MealServices } from './meal-services';
import {
  deleteRecipe,
  duplicateRecipe,
  getRecipe,
  labelLine,
  listRecipes,
  matchLine,
  removeLine,
  saveRecipe,
  setLineGrams,
} from './recipes';
import { addOtherUser, setup } from './test-helpers';
import { createFakeUsdaClient } from './usda-fake';

afterEach(closeTestDbs);

const fake: MealServices = { ai: createFakeMealAi(), usda: createFakeUsdaClient() };
const down: MealServices = {
  ai: {
    parse: async () => {
      throw new MealAiUnavailableError();
    },
    readPhoto: async () => ({ kind: 'none' }),
        suggest: async () => [],
    resolve: async () => [],
  },
  usda: createFakeUsdaClient(),
};
/** Fails the test if the AI is called at all. */
const noAi: MealServices = {
  ai: {
    parse: async () => {
      throw new Error('the AI must not be called');
    },
    readPhoto: async () => ({ kind: 'none' }),
        suggest: async () => [],
    resolve: async () => {
      throw new Error('the AI must not be called');
    },
  },
  usda: null,
};
/** Saves a meal whose every line points at `ingredientId`, as a wrong match by the AI used to leave it. */
async function saveWronglyMatched(db: Db, userId: string, name: string, text: string, ingredientId: string): Promise<string> {
  const id = await saveRecipe(db, userId, null, { name, portions: 1, text }, fake);
  for (const l of (await getRecipe(db, userId, id)).lines) {
    await matchLine(db, userId, l.id, { kind: 'saved', id: ingredientId }, fake);
  }
  return id;
}
const TEXT = '200 g chicken breast, 100 g basmati rice, 40 g sweet chilli sauce';
const input = { name: 'Chicken rice', portions: 2, text: TEXT };

describe('recipes', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));

  it('saves a recipe with totals and per portion', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const view = await getRecipe(db, userId, id);
    expect(view.lines.map((l) => l.name)).toEqual(['chicken breast', 'basmati rice', 'sweet chilli sauce']);
    expect(view.total.kcal).toBeCloseTo(677, 5);
    expect(view.perPortion.kcal).toBeCloseTo(338.5, 5);
    expect(view.estimated).toEqual(['sweet chilli sauce']);
    expect(view.needsFixing).toEqual([]);
    const list = await listRecipes(db, userId);
    expect(list).toEqual([{ id, name: 'Chicken rice', perPortionKcal: expect.closeTo(338.5, 5), hasEstimate: true }]);
  });

  it('lists the most recently updated recipe first', async () => {
    const a = await saveRecipe(db, userId, null, { ...input, name: 'A' }, fake);
    const b = await saveRecipe(db, userId, null, { ...input, name: 'B' }, fake);
    await saveRecipe(db, userId, a, { ...input, name: 'A' }, fake);
    expect((await listRecipes(db, userId)).map((r) => r.id)).toEqual([a, b]);
  });

  it('lists for logging by the latest log first, then meals never logged by last edit', async () => {
    const a = await saveRecipe(db, userId, null, { ...input, name: 'A' }, fake);
    const b = await saveRecipe(db, userId, null, { ...input, name: 'B' }, fake);
    const c = await saveRecipe(db, userId, null, { ...input, name: 'C' }, fake);
    const d = await saveRecipe(db, userId, null, { ...input, name: 'D' }, fake);
    await logRecipe(db, userId, { recipeId: a, portions: 1 }, new Date('2026-12-10T08:00:00Z'));
    await logRecipe(db, userId, { recipeId: b, portions: 1 }, new Date('2026-12-11T08:00:00Z'));
    await logRecipe(db, userId, { recipeId: a, portions: 1 }, new Date('2026-12-09T08:00:00Z'));
    const other = await addOtherUser(db);
    await saveRecipe(db, other, null, { ...input, name: 'Theirs' }, fake);
    const ids = async (order?: 'logged') => (await listRecipes(db, userId, order)).map((r) => r.id);
    expect(await ids('logged')).toEqual([b, a, d, c]);
    expect(await ids()).toEqual([d, c, b, a]);
    await logRecipe(db, userId, { recipeId: c, portions: 1 }, new Date('2026-12-12T08:00:00Z'));
    expect(await ids('logged')).toEqual([c, b, a, d]);
  });

  it('AI down leaves an existing recipe untouched', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const before = await getRecipe(db, userId, id);
    await expect(
      saveRecipe(db, userId, id, { ...input, name: 'Changed', text: `${TEXT}, 1 egg` }, down),
    ).rejects.toBeInstanceOf(MealAiUnavailableError);
    expect(await getRecipe(db, userId, id)).toEqual(before);
  });

  it('reparse keeps fixes on unchanged lines', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const first = await getRecipe(db, userId, id);
    await setLineGrams(db, userId, first.lines[0].id, 250);
    await matchLine(db, userId, first.lines[1].id, { kind: 'usda', fdcId: 9000003 }, fake);
    const fixed = await getRecipe(db, userId, id);

    await saveRecipe(db, userId, id, { ...input, text: `${TEXT}, 1 egg` }, fake);
    const after = await getRecipe(db, userId, id);
    expect(after.lines).toHaveLength(4);
    expect(after.lines[0].grams).toBe(250);
    expect(after.lines[1].ingredient).toEqual(fixed.lines[1].ingredient);
    expect(after.lines[1].nutrition).toEqual(fixed.lines[1].nutrition);
    expect(after.lines[3].name).toBe('egg');
    expect(after.lines[3].grams).toBe(50);
  });

  it('reparse keeps a line rematched to a different saved ingredient', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const rice = (await getRecipe(db, userId, id)).lines[1];
    const mine = await createIngredient(db, userId, {
      name: 'My rice',
      state: 'cooked',
      kind: 'generic',
      per100g: { kcal: 120, proteinG: 3, carbsG: 26, fatG: 0.3, fibreG: null },
      source: 'label',
    });
    await matchLine(db, userId, rice.id, { kind: 'saved', id: mine.id }, fake);

    await saveRecipe(db, userId, id, { ...input, text: `${TEXT}, 1 egg` }, fake);
    const after = await getRecipe(db, userId, id);
    expect(after.lines[1].sourceText).toBe('100 g basmati rice');
    expect(after.lines[1].ingredient?.id).toBe(mine.id);
    expect(after.lines[1].nutrition?.kcal).toBeCloseTo(120, 5);
  });

  it('reparse works an unfixed needs-fixing line out again', async () => {
    const usdaDown: MealServices = { ai: { parse: fake.ai.parse, resolve: async () => [], readPhoto: fake.ai.readPhoto, suggest: async () => [] }, usda: null };
    const id = await saveRecipe(db, userId, null, { ...input, text: '100 g basmati rice' }, usdaDown);
    expect((await getRecipe(db, userId, id)).lines[0].ingredient).toBeNull();

    await saveRecipe(db, userId, id, { ...input, text: '100 g basmati rice, 1 egg' }, fake);
    const after = await getRecipe(db, userId, id);
    expect(after.lines[0].ingredient?.source).toBe('usda');
    expect(after.lines[0].grams).toBe(100);
    expect(after.needsFixing).toEqual([]);
  });

  it('editing only the name, portions or notes saves without the AI and keeps the lines and fixes', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const first = await getRecipe(db, userId, id);
    await setLineGrams(db, userId, first.lines[0].id, 250);
    await labelLine(db, userId, first.lines[2].id, { value: 300, unit: 'kcal', proteinG: 1, carbsG: 60, fatG: 2 });
    const fixed = await getRecipe(db, userId, id);

    await saveRecipe(db, userId, id, { name: 'Renamed', portions: 6, text: `  ${TEXT}\n`, notes: 'Hot' }, noAi);
    const after = await getRecipe(db, userId, id);
    expect(after).toMatchObject({ name: 'Renamed', portions: 6, notes: 'Hot', ingredientText: TEXT });
    expect(after.lines).toEqual(fixed.lines);
    expect(after.total).toEqual(fixed.total);
    expect(after.perPortion.kcal).toBeCloseTo(fixed.total.kcal / 6, 5);
  });

  it('fixing a wrong match leaves other meals that use the matched ingredient alone', async () => {
    const milk = await createIngredient(db, userId, {
      name: 'milk',
      state: 'raw',
      kind: 'generic',
      per100g: { kcal: 64, proteinG: 3.3, carbsG: 4.8, fatG: 3.6, fibreG: null },
      source: 'estimate',
    });
    const latte = await saveRecipe(db, userId, null, { name: 'Latte', portions: 1, text: '200 g milk' }, fake);
    const latteBefore = await getRecipe(db, userId, latte);
    expect(latteBefore.lines[0].ingredient?.id).toBe(milk.id);

    const oat = await saveWronglyMatched(db, userId, 'Oat latte', '200 g oat milk, 50 g almond milk', milk.id);
    const wrong = await getRecipe(db, userId, oat);
    expect(wrong.lines.map((l) => l.ingredient?.id)).toEqual([milk.id, milk.id]);

    await matchLine(db, userId, wrong.lines[0].id, { kind: 'usda', fdcId: 9000002 }, fake);
    await labelLine(db, userId, wrong.lines[1].id, { value: 20, unit: 'kcal', proteinG: 1, carbsG: 1, fatG: 1 });

    expect(await getRecipe(db, userId, latte)).toEqual(latteBefore);
    const [milkAfter] = await db.select().from(ingredient).where(eq(ingredient.id, milk.id));
    expect(milkAfter).toMatchObject({ name: 'milk', kcal: 64, source: 'estimate' });
    const fixed = await getRecipe(db, userId, oat);
    expect(fixed.lines[0].ingredient).toMatchObject({ name: 'oat milk', source: 'usda' });
    expect(fixed.lines[0].nutrition?.kcal).toBeCloseTo(730, 5);
    expect(fixed.lines[1].ingredient).toMatchObject({ name: 'almond milk', source: 'label' });
    expect(fixed.lines[1].nutrition?.kcal).toBeCloseTo(10, 5);
  });

  it('rematching a wrong match to another saved food keeps the saved food it was matched to', async () => {
    const milk = await createIngredient(db, userId, {
      name: 'milk',
      state: 'raw',
      kind: 'generic',
      per100g: { kcal: 64, proteinG: 3.3, carbsG: 4.8, fatG: 3.6, fibreG: null },
      source: 'estimate',
    });
    const oatMilk = await createIngredient(db, userId, {
      name: 'Oatly',
      state: 'raw',
      kind: 'packaged',
      per100g: { kcal: 46, proteinG: 1, carbsG: 6.7, fatG: 1.5, fibreG: null },
      source: 'label',
    });
    const id = await saveWronglyMatched(db, userId, 'Oat latte', '200 g oat milk', milk.id);
    const line = (await getRecipe(db, userId, id)).lines[0];
    await matchLine(db, userId, line.id, { kind: 'saved', id: oatMilk.id }, fake);
    expect((await getRecipe(db, userId, id)).lines[0].ingredient?.id).toBe(oatMilk.id);
    expect(await db.select({ id: ingredient.id }).from(ingredient).where(eq(ingredient.id, milk.id))).toHaveLength(1);
  });

  it('needs-fixing lines count as zero and are listed', async () => {
    const id = await saveRecipe(db, userId, null, { ...input, text: '200 g chicken breast, salt' }, fake);
    const view = await getRecipe(db, userId, id);
    const salt = view.lines[1];
    expect(salt.grams).toBeNull();
    expect(salt.nutrition).toBeNull();
    expect(view.needsFixing).toEqual([salt.name]);
    expect(view.total.kcal).toBeCloseTo(212, 5);
    await setLineGrams(db, userId, salt.id, 5);
    const fixed = await getRecipe(db, userId, id);
    if (fixed.lines[1].ingredient) expect(fixed.needsFixing).toEqual([]);
  });

  it('a line the parser could not name is listed by its original text', async () => {
    const unnamed: MealServices = {
      ai: {
        parse: async (text, saved) => [
          ...(await fake.ai.parse('200 g chicken breast', saved)),
          {
            text: 'a pinch of ???',
            name: ' ., ',
            state: 'na',
            quantity: null,
            unit: null,
            grams: null,
            kind: 'generic',
            savedId: null,
            search: null,
          },
        ],
        resolve: fake.ai.resolve,
        readPhoto: async () => ({ kind: 'none' }),
        suggest: async () => [],
      },
      usda: fake.usda,
    };
    const id = await saveRecipe(db, userId, null, { ...input, text: '200 g chicken breast, a pinch of ???' }, unnamed);
    const view = await getRecipe(db, userId, id);
    expect(view.lines[1].ingredient).toBeNull();
    expect(view.needsFixing).toEqual(['a pinch of ???']);
  });

  it('lines without an ingredient need fixing even with grams', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const view = await getRecipe(db, userId, id);
    await db.delete(ingredient).where(eq(ingredient.userId, userId));
    const after = await getRecipe(db, userId, id);
    expect(after.lines[0].ingredient).toBeNull();
    expect(after.lines[0].nutrition).toBeNull();
    expect(after.needsFixing).toContain(view.lines[0].name);
  });

  it('rejects grams outside 0 to 5,000', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const line = (await getRecipe(db, userId, id)).lines[0];
    for (const g of [0, -1, 5001, Number.NaN, Infinity]) {
      await expect(setLineGrams(db, userId, line.id, g)).rejects.toMatchObject({
        fields: { grams: 'Enter grams above 0, up to 5,000.' },
      });
    }
    await setLineGrams(db, userId, line.id, 5000);
    expect((await getRecipe(db, userId, id)).lines[0].grams).toBe(5000);
  });

  it('matchLine to a saved ingredient deletes the unused old one', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const view = await getRecipe(db, userId, id);
    const rice = view.lines[1];
    const mine = await createIngredient(db, userId, {
      name: 'My rice',
      state: 'cooked',
      kind: 'generic',
      per100g: { kcal: 120, proteinG: 3, carbsG: 26, fatG: 0.3, fibreG: null },
      source: 'label',
    });
    await matchLine(db, userId, rice.id, { kind: 'saved', id: mine.id }, fake);
    const after = await getRecipe(db, userId, id);
    expect(after.lines[1].ingredient?.id).toBe(mine.id);
    const rows = await db.select({ id: ingredient.id }).from(ingredient).where(eq(ingredient.id, rice.ingredient!.id));
    expect(rows).toHaveLength(0);
  });

  it('matchLine keeps the old ingredient while another line uses it', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const other = await saveRecipe(db, userId, null, { ...input, name: 'Again' }, fake);
    const rice = (await getRecipe(db, userId, id)).lines[1];
    const mine = await createIngredient(db, userId, {
      name: 'My rice',
      state: 'cooked',
      kind: 'generic',
      per100g: { kcal: 120, proteinG: 3, carbsG: 26, fatG: 0.3, fibreG: null },
      source: 'label',
    });
    await matchLine(db, userId, rice.id, { kind: 'saved', id: mine.id }, fake);
    const still = await db.select({ id: ingredient.id }).from(ingredient).where(eq(ingredient.id, rice.ingredient!.id));
    expect(still).toHaveLength(1);
    expect((await getRecipe(db, userId, other)).lines[1].ingredient?.id).toBe(rice.ingredient!.id);
  });

  it('labelLine points the line at the label figures', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const sauce = (await getRecipe(db, userId, id)).lines[2];
    await labelLine(db, userId, sauce.id, { value: 300, unit: 'kcal', proteinG: 1, carbsG: 60, fatG: 2 });
    const after = (await getRecipe(db, userId, id)).lines[2];
    expect(after.ingredient?.source).toBe('label');
    expect(after.nutrition?.kcal).toBeCloseTo(120, 5);
  });

  it('removeLine drops the fragment from the text', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const lines = (await getRecipe(db, userId, id)).lines;
    await removeLine(db, userId, lines[1].id);
    let view = await getRecipe(db, userId, id);
    expect(view.ingredientText).toBe('200 g chicken breast, 40 g sweet chilli sauce');
    expect(view.lines.map((l) => l.name)).toEqual(['chicken breast', 'sweet chilli sauce']);
    await removeLine(db, userId, lines[2].id);
    view = await getRecipe(db, userId, id);
    expect(view.ingredientText).toBe('200 g chicken breast');
    await removeLine(db, userId, lines[0].id);
    expect((await getRecipe(db, userId, id)).ingredientText).toBe('');
  });

  it('removeLine removes a whole item, never part of another', async () => {
    const salty = await saveRecipe(db, userId, null, { ...input, text: 'salt and pepper, salt' }, fake);
    const saltLines = (await getRecipe(db, userId, salty)).lines;
    await removeLine(db, userId, saltLines[1].id);
    expect((await getRecipe(db, userId, salty)).ingredientText).toBe('salt and pepper');

    const rice = await saveRecipe(db, userId, null, { ...input, text: '110 g rice, 10 g rice' }, fake);
    const riceLines = (await getRecipe(db, userId, rice)).lines;
    await removeLine(db, userId, riceLines[1].id);
    expect((await getRecipe(db, userId, rice)).ingredientText).toBe('110 g rice');

    const middle = await saveRecipe(db, userId, null, { ...input, text: '1 egg, 10 g rice, 1 egg' }, fake);
    const middleLines = (await getRecipe(db, userId, middle)).lines;
    await removeLine(db, userId, middleLines[1].id);
    expect((await getRecipe(db, userId, middle)).ingredientText).toBe('1 egg, 1 egg');
  });

  it('removeLine handles line breaks', async () => {
    const id = await saveRecipe(db, userId, null, { ...input, text: '200 g chicken breast\n100 g basmati rice' }, fake);
    const lines = (await getRecipe(db, userId, id)).lines;
    await removeLine(db, userId, lines[0].id);
    expect((await getRecipe(db, userId, id)).ingredientText).toBe('100 g basmati rice');
  });

  it('duplicate copies lines and appends (copy)', async () => {
    const id = await saveRecipe(db, userId, null, { ...input, notes: 'Hot' }, fake);
    const copyId = await duplicateRecipe(db, userId, id);
    const a = await getRecipe(db, userId, id);
    const b = await getRecipe(db, userId, copyId);
    expect(copyId).not.toBe(id);
    expect(b.name).toBe('Chicken rice (copy)');
    expect(b.notes).toBe('Hot');
    expect(b.total).toEqual(a.total);
    expect(b.lines.map((l) => l.sourceText)).toEqual(a.lines.map((l) => l.sourceText));
    expect(b.lines.map((l) => l.id)).not.toEqual(a.lines.map((l) => l.id));
  });

  it('duplicate trims the name to 100 characters', async () => {
    const id = await saveRecipe(db, userId, null, { ...input, name: 'x'.repeat(100) }, fake);
    const copy = await getRecipe(db, userId, await duplicateRecipe(db, userId, id));
    expect(copy.name).toHaveLength(100);
    expect(copy.name.endsWith(' (copy)')).toBe(true);
  });

  it('delete removes the recipe and its lines', async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    await deleteRecipe(db, userId, id);
    expect(await db.select().from(recipe)).toHaveLength(0);
    expect(await db.select().from(recipeLine)).toHaveLength(0);
    await expect(getRecipe(db, userId, id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("another owner's recipe or line is NotFoundError", async () => {
    const id = await saveRecipe(db, userId, null, input, fake);
    const lineId = (await getRecipe(db, userId, id)).lines[0].id;
    const other = await addOtherUser(db);
    const nf = NotFoundError;
    await expect(getRecipe(db, other, id)).rejects.toBeInstanceOf(nf);
    await expect(saveRecipe(db, other, id, input, fake)).rejects.toBeInstanceOf(nf);
    await expect(duplicateRecipe(db, other, id)).rejects.toBeInstanceOf(nf);
    await expect(deleteRecipe(db, other, id)).rejects.toBeInstanceOf(nf);
    await expect(setLineGrams(db, other, lineId, 10)).rejects.toBeInstanceOf(nf);
    await expect(removeLine(db, other, lineId)).rejects.toBeInstanceOf(nf);
    await expect(matchLine(db, other, lineId, { kind: 'usda', fdcId: 9000003 }, fake)).rejects.toBeInstanceOf(nf);
    await expect(
      labelLine(db, other, lineId, { value: 1, unit: 'kcal', proteinG: 0, carbsG: 0, fatG: 0 }),
    ).rejects.toBeInstanceOf(nf);
    expect(await listRecipes(db, other)).toEqual([]);
    await expect(getRecipe(db, userId, 'not-a-uuid')).rejects.toBeInstanceOf(nf);
  });

  it('validation', async () => {
    const fieldsOf = async (over: object) => {
      try {
        await saveRecipe(db, userId, null, { ...input, ...over }, fake);
      } catch (e) {
        if (e instanceof ValidationError) return Object.keys(e.fields);
        throw e;
      }
      return [];
    };
    expect(await fieldsOf({ portions: 0 })).toEqual(['portions']);
    expect(await fieldsOf({ portions: 1.5 })).toEqual(['portions']);
    expect(await fieldsOf({ portions: 51 })).toEqual(['portions']);
    expect(await fieldsOf({ name: '  ' })).toEqual(['name']);
    expect(await fieldsOf({ name: 'x'.repeat(101) })).toEqual(['name']);
    expect(await fieldsOf({ notes: 'n'.repeat(1001) })).toEqual(['notes']);
    expect(await fieldsOf({ text: '  ' })).toEqual(['text']);
    expect(await fieldsOf({ notes: 'n'.repeat(1000), portions: 50 })).toEqual([]);
  });
});
