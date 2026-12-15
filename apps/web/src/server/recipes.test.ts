import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, recipe, recipeLine } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { NotFoundError, ValidationError } from './errors';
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
    resolve: async () => [],
  },
  usda: createFakeUsdaClient(),
};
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
      per100g: { kcal: 120, proteinG: 3, carbsG: 26, fatG: 0.3 },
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
      per100g: { kcal: 120, proteinG: 3, carbsG: 26, fatG: 0.3 },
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
