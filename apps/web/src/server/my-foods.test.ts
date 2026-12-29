import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { foodLog, ingredient, recipe, recipeLine } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { createIngredient, saveLabelFood, type LabelInput } from './ingredients';
import {
  deleteFood,
  foodUsedIn,
  getFood,
  listFoods,
  updateFood,
  usedInMessage,
  type FoodEdit,
} from './my-foods';
import { getRecipe } from './recipes';
import { addOtherUser, setup } from './test-helpers';

const LABEL = { value: 400, unit: 'kcal' as const, proteinG: 10, carbsG: 50, fatG: 5 };
const NO_SERVING = { servingG: null, servingName: null };
const edit = (name: string, over: Partial<FoodEdit> = {}): FoodEdit => ({
  name,
  label: LABEL,
  serving: NO_SERVING,
  ...over,
});

describe('my foods', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  const labelFood = (name: string, owner = userId) => saveLabelFood(db, owner, name, LABEL);
  const usdaFood = async (name: string, per100g: { kcal: number; proteinG: number; carbsG: number; fatG: number; fibreG: number | null }) =>
    (await createIngredient(db, userId, { name, state: 'raw', kind: 'generic', per100g, source: 'usda', usdaFdcId: 123 })).id;
  const addMeal = async (name: string, ingredientId: string, portions = 1) => {
    const [r] = await db
      .insert(recipe)
      .values({ userId, name, portions, ingredientText: '' })
      .returning({ id: recipe.id });
    await db.insert(recipeLine).values({
      recipeId: r.id,
      position: 0,
      sourceText: '100 g food',
      name: 'food',
      state: 'na',
      grams: 100,
      ingredientId,
    });
    return r.id;
  };

  it('lists every food of the owner only, A to Z', async () => {
    await labelFood('Oats');
    await labelFood('apples');
    await labelFood('Weet-Bix');
    await labelFood('Beans', await addOtherUser(db));
    expect((await listFoods(db, userId)).map((f) => f.name)).toEqual(['apples', 'Oats', 'Weet-Bix']);
  });

  it('a kJ owner saving unchanged figures keeps a USDA food as USDA', async () => {
    const id = await usdaFood('Rice', { kcal: 130, proteinG: 2.68, carbsG: 28.2, fatG: 0.3, fibreG: null });
    await updateFood(db, userId, id, {
      name: 'Rice',
      label: { value: 544, unit: 'kj', proteinG: 2.7, carbsG: 28.2, fatG: 0.3 },
      serving: NO_SERVING,
    });
    expect(await getFood(db, userId, id)).toMatchObject({ source: 'usda', per100g: { kcal: 130 } });
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(row.usdaFdcId).toBe(123);
    expect(row.kind).toBe('generic');
  });

  it('changed figures become label figures', async () => {
    const id = await usdaFood('Rice', { kcal: 130, proteinG: 2.7, carbsG: 28.2, fatG: 0.3, fibreG: null });
    await updateFood(db, userId, id, edit('Rice', { label: { ...LABEL, value: 150 } }));
    expect(await getFood(db, userId, id)).toMatchObject({ source: 'label', per100g: { kcal: 150, proteinG: 10 } });
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(row.kind).toBe('packaged');
    expect(row.usdaFdcId).toBeNull();
  });

  it('a new case or spacing of the same name saves', async () => {
    const id = await labelFood('Weet-Bix');
    await updateFood(db, userId, id, edit('weet-bix '));
    expect(await getFood(db, userId, id)).toMatchObject({ name: 'weet-bix' });
  });

  it("another food's name is a clash", async () => {
    await labelFood('Weet-Bix');
    const oatsId = await labelFood('Oats');
    await expect(updateFood(db, userId, oatsId, edit('Weet-Bix'))).rejects.toMatchObject({
      fields: { name: 'You already have a food called Weet-Bix.' },
    });
    await expect(updateFood(db, userId, oatsId, edit('  WEET-bix '))).rejects.toMatchObject({
      fields: { name: 'You already have a food called WEET-bix.' },
    });
    expect((await getFood(db, userId, oatsId)).name).toBe('Oats');
  });

  it('collects every problem into one error', async () => {
    const id = await labelFood('Oats');
    const err = await updateFood(db, userId, id, {
      name: '   ',
      label: { ...LABEL, proteinG: -1 },
      serving: { servingG: 0, servingName: null },
    }).catch((e) => e);
    expect(err.fields).toMatchObject({
      name: 'Enter a name.',
      proteinG: expect.any(String),
      servingG: 'Enter a serving size above 0, up to 5,000 g.',
    });
  });

  it('an edit replaces the serving and can clear it', async () => {
    const id = await labelFood('Weet-Bix');
    await updateFood(db, userId, id, edit('Weet-Bix', { serving: { servingG: 45, servingName: ' 2 biscuits ' } }));
    expect(await getFood(db, userId, id)).toMatchObject({ servingG: 45, servingName: '2 biscuits' });
    await updateFood(db, userId, id, edit('Weet-Bix', { serving: { servingG: 30, servingName: null } }));
    expect(await getFood(db, userId, id)).toMatchObject({ servingG: 30, servingName: null });
    await updateFood(db, userId, id, edit('Weet-Bix'));
    expect(await getFood(db, userId, id)).toMatchObject({ servingG: null, servingName: null });
  });

  it('a food in a meal is not deleted, and the meals are named', async () => {
    const id = await labelFood('Muesli');
    await addMeal('Overnight oats', id);
    await addMeal('Muesli bowl', id);
    await expect(deleteFood(db, userId, id)).rejects.toMatchObject({
      fields: { form: 'Used in Muesli bowl and Overnight oats. Remove it from those meals first.' },
    });
    expect(await foodUsedIn(db, userId, id)).toEqual(['Muesli bowl', 'Overnight oats']);
    expect(await getFood(db, userId, id)).toMatchObject({ name: 'Muesli' });
  });

  it('a meal that starts using a food after the page loaded stops the delete', async () => {
    const id = await labelFood('Muesli');
    await getFood(db, userId, id); // the page loads
    await addMeal('Muesli bowl', id); // then a meal picks the food up
    await expect(deleteFood(db, userId, id)).rejects.toMatchObject({
      fields: { form: 'Used in Muesli bowl. Remove it from that meal first.' },
    });
    expect(await listFoods(db, userId)).toHaveLength(1);
  });

  it('a food only in log entries is deleted, and the entries keep their totals', async () => {
    const id = await labelFood('Muesli');
    await db.insert(foodLog).values({
      userId,
      day: '2026-12-17',
      loggedAt: new Date(),
      source: 'text',
      name: 'Muesli',
      kcal: 320,
      enteredUnit: 'kcal',
      enteredValue: 320,
    });
    await deleteFood(db, userId, id);
    expect(await listFoods(db, userId)).toEqual([]);
    const [entry] = await db.select().from(foodLog);
    expect(entry).toMatchObject({ name: 'Muesli', kcal: 320 });
  });

  it("another owner's food or a malformed id is not found", async () => {
    const theirs = await labelFood('Beans', await addOtherUser(db));
    for (const id of [theirs, 'not-an-id', '00000000-0000-4000-8000-000000000000']) {
      const bad = { name: 'NotFoundError' }; // checkId gives NotFoundError for a malformed id
      await expect(getFood(db, userId, id)).rejects.toMatchObject(bad);
      await expect(updateFood(db, userId, id, edit('X'))).rejects.toMatchObject(bad);
      await expect(deleteFood(db, userId, id)).rejects.toMatchObject(bad);
    }
    const [still] = await db.select().from(ingredient).where(eq(ingredient.id, theirs));
    expect(still.name).toBe('Beans');
  });

  it('usedInMessage lists up to three meals', () => {
    expect(usedInMessage(['A'])).toBe('Used in A. Remove it from that meal first.');
    expect(usedInMessage(['A', 'B'])).toBe('Used in A and B. Remove it from those meals first.');
    expect(usedInMessage(['A', 'B', 'C'])).toBe('Used in A, B and C. Remove it from those meals first.');
    expect(usedInMessage(['A', 'B', 'C', 'D', 'E'])).toBe('Used in A, B, C and 2 more. Remove it from those meals first.');
  });

  describe('fibre', () => {
    const RICE = { kcal: 130, proteinG: 2.68, carbsG: 28.2, fatG: 0.3 };
    const same = { value: 130, unit: 'kcal' as const, proteinG: 2.7, carbsG: 28.2, fatG: 0.3 };
    const row = async (id: string) => (await db.select().from(ingredient).where(eq(ingredient.id, id)))[0];
    const save = (id: string, label: LabelInput) => updateFood(db, userId, id, edit('Rice', { label }));

    it('changing only the fibre keeps a USDA food a USDA food', async () => {
      const id = await usdaFood('Rice', { ...RICE, fibreG: null });
      await save(id, { ...same, fibreG: 0.4 });
      expect(await row(id)).toMatchObject({ source: 'usda', usdaFdcId: 123, kcal: 130, proteinG: 2.68, fibreG: 0.4 });
    });

    it('an untouched box, or a form without one, leaves the exact figure', async () => {
      const id = await usdaFood('Rice', { ...RICE, fibreG: 0.44 });
      await save(id, { ...same, fibreG: 0.4 });
      expect((await row(id)).fibreG).toBe(0.44);
      await save(id, { ...same, value: 150 }); // no fibre field at all
      expect(await row(id)).toMatchObject({ source: 'label', kcal: 150, fibreG: 0.44 });
    });

    it('clearing the box clears the figure for good', async () => {
      const id = await usdaFood('Rice', { ...RICE, fibreG: 0.4 });
      await save(id, { ...same, fibreG: null });
      expect((await row(id)).fibreG).toBeNull();
      expect((await row(id)).fibreCheckedAt).not.toBeNull();
    });

    it('a figure cleared on a label food stays cleared when its calories change later', async () => {
      const id = await saveLabelFood(db, userId, 'Rice', { ...same, fibreG: 3 });
      await save(id, { ...same, fibreG: null });
      await save(id, { ...same, value: 150, fibreG: null });
      expect(await row(id)).toMatchObject({ kcal: 150, fibreG: null });
      expect((await row(id)).fibreCheckedAt).not.toBeNull();
    });

    it('a box that was blank and stays blank leaves the food to be looked up', async () => {
      const id = await usdaFood('Rice', { ...RICE, fibreG: null });
      await save(id, { ...same, fibreG: null });
      expect((await row(id)).fibreCheckedAt).toBeNull();
    });

    it('figures that make it a label food are looked up afresh, unless the box was cleared with them', async () => {
      const looked = await usdaFood('Rice', { ...RICE, fibreG: null });
      await db.update(ingredient).set({ fibreCheckedAt: new Date() }).where(eq(ingredient.id, looked));
      await save(looked, { ...same, value: 150, fibreG: null });
      expect(await row(looked)).toMatchObject({ source: 'label', fibreCheckedAt: null });
      const cleared = await usdaFood('Beans', { ...RICE, fibreG: 7 });
      await updateFood(db, userId, cleared, edit('Beans', { label: { ...same, value: 150, fibreG: null } }));
      expect(await row(cleared)).toMatchObject({ source: 'label', fibreG: null });
      expect((await row(cleared)).fibreCheckedAt).not.toBeNull();
    });
  });

  it('editing a food changes a meal that uses it', async () => {
    const id = await labelFood('Muesli');
    const mealId = await addMeal('Muesli bowl', id);
    expect((await getRecipe(db, userId, mealId)).perPortion.kcal).toBeCloseTo(400);
    await updateFood(db, userId, id, edit('Muesli', { label: { ...LABEL, value: 300 } }));
    expect((await getRecipe(db, userId, mealId)).perPortion.kcal).toBeCloseTo(300);
  });
});
