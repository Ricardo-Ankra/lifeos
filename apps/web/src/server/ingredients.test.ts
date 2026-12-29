import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { ingredient, recipe, recipeLine } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import {
  applyLabel,
  applyMatch,
  checkServing,
  createIngredient,
  deleteIfUnused,
  getIngredients,
  listSavedRefs,
  saveLabelFood,
  searchFoods,
} from './ingredients';
import { NotFoundError, ValidationError } from './errors';
import { createFakeMealAi } from './meal-ai-fake';
import type { MealServices } from './meal-services';
import { addOtherUser, setup } from './test-helpers';
import { createFakeUsdaClient, FAKE_USDA_FOODS } from './usda-fake';

const services: MealServices = { ai: createFakeMealAi(), usda: createFakeUsdaClient() };
const per100g = { kcal: 100, proteinG: 10, carbsG: 10, fatG: 1, fibreG: null };
const BREAD_FDC = 9000007;

describe('ingredients', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeTestDbs();
  });

  const make = (name: string, state: 'raw' | 'cooked' | 'na' = 'raw', owner = userId) =>
    createIngredient(db, owner, { name, state, kind: 'generic', per100g, source: 'estimate' });

  it('createIngredient returns the existing row on a unique conflict', async () => {
    const first = await make('Chicken breast');
    const again = await createIngredient(db, userId, {
      name: ' chicken  breast ',
      state: 'raw',
      kind: 'generic',
      per100g: { ...per100g, kcal: 500 },
      source: 'label',
    });
    expect(again.id).toBe(first.id);
    expect(again.kcal).toBe(100);
    expect(await db.select().from(ingredient)).toHaveLength(1);
  });

  it('listSavedRefs and getIngredients only see the owner', async () => {
    const mine = await make('Rice');
    const other = await addOtherUser(db);
    const theirs = await make('Beans', 'raw', other);
    expect(await listSavedRefs(db, userId)).toEqual([
      { id: mine.id, name: 'Rice', state: 'raw', servingG: null, servingName: null },
    ]);
    const map = await getIngredients(db, userId, [mine.id, theirs.id]);
    expect([...map.keys()]).toEqual([mine.id]);
    expect((await getIngredients(db, userId, [])).size).toBe(0);
  });

  it('listSavedRefs returns each serving', async () => {
    await saveLabelFood(db, userId, 'Weet-Bix', { value: 400, unit: 'kcal', proteinG: 10, carbsG: 50, fatG: 5 }, {
      servingG: 45,
      servingName: '2 biscuits',
    });
    expect(await listSavedRefs(db, userId)).toEqual([
      expect.objectContaining({ name: 'Weet-Bix', servingG: 45, servingName: '2 biscuits' }),
    ]);
  });

  it('searchFoods lists saved matches first, then USDA', async () => {
    const saved = await make('Basmati rice, home brand');
    const found = await searchFoods(db, userId, 'rice', services);
    expect(found[0]).toMatchObject({ kind: 'saved', id: saved.id });
    expect(found.slice(1).every((f) => f.kind === 'usda')).toBe(true);
    expect(found.some((f) => f.kind === 'usda')).toBe(true);
  });

  it('searchFoods gives saved only when USDA is unavailable', async () => {
    await make('Rice');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const down: MealServices = {
      ai: services.ai,
      usda: {
        search: async () => {
          throw new Error('boom');
        },
        get: async () => null,
      },
    };
    expect(await searchFoods(db, userId, 'rice', down)).toHaveLength(1);
    expect(error).toHaveBeenCalled();
    expect(await searchFoods(db, userId, 'rice', { ai: services.ai, usda: null })).toHaveLength(1);
  });

  it('applyMatch usda overwrites in place', async () => {
    const row = await make('Bread');
    const id = await applyMatch(
      db,
      userId,
      { ingredientId: row.id, name: 'Bread', state: 'raw' },
      { kind: 'usda', fdcId: BREAD_FDC },
      services,
    );
    expect(id).toBe(row.id);
    const [after] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(after).toMatchObject({ kcal: 252, source: 'usda', kind: 'generic', usdaFdcId: BREAD_FDC });
    expect(await db.select().from(ingredient)).toHaveLength(1);
  });

  it('applyMatch usda leaves a wrongly matched ingredient alone and fixes the one named after the line', async () => {
    const milk = await make('milk');
    const id = await applyMatch(
      db,
      userId,
      { ingredientId: milk.id, name: 'oat milk', state: 'raw' },
      { kind: 'usda', fdcId: BREAD_FDC },
      services,
    );
    expect(id).not.toBe(milk.id);
    const [kept] = await db.select().from(ingredient).where(eq(ingredient.id, milk.id));
    expect(kept).toMatchObject({ name: 'milk', kcal: 100, source: 'estimate' });
    const [made] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(made).toMatchObject({ name: 'oat milk', kcal: 252, source: 'usda', usdaFdcId: BREAD_FDC });
  });

  it('applyMatch usda overwrites an existing ingredient named after the line with the picked food', async () => {
    const milk = await make('milk');
    const oat = await make('oat milk');
    const id = await applyMatch(
      db,
      userId,
      { ingredientId: milk.id, name: 'Oat milk', state: 'raw' },
      { kind: 'usda', fdcId: BREAD_FDC },
      services,
    );
    expect(id).toBe(oat.id);
    const [after] = await db.select().from(ingredient).where(eq(ingredient.id, oat.id));
    expect(after).toMatchObject({ kcal: 252, source: 'usda', usdaFdcId: BREAD_FDC });
    const fresh = await applyMatch(
      db,
      userId,
      { ingredientId: null, name: 'milk', state: 'raw' },
      { kind: 'usda', fdcId: BREAD_FDC },
      services,
    );
    expect(fresh).toBe(milk.id);
    const [milkAfter] = await db.select().from(ingredient).where(eq(ingredient.id, milk.id));
    expect(milkAfter).toMatchObject({ kcal: 252, source: 'usda' });
  });

  it('applyMatch rejects an fdcId that is not a positive whole number', async () => {
    const target = { ingredientId: null, name: 'Bread', state: 'raw' as const };
    for (const fdcId of [0, -5, 1.5, Number.NaN, Infinity]) {
      const err = await applyMatch(db, userId, target, { kind: 'usda', fdcId }, services).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fields).toEqual({ form: "That food's figures look wrong. Choose another." });
    }
    const asText = await applyMatch(
      db,
      userId,
      target,
      { kind: 'usda', fdcId: '9000007/../x' as unknown as number },
      services,
    ).catch((e) => e);
    expect(asText).toBeInstanceOf(ValidationError);
  });

  it('applyMatch usda creates an ingredient when the line has none', async () => {
    const id = await applyMatch(
      db,
      userId,
      { ingredientId: null, name: 'Bread', state: 'raw' },
      { kind: 'usda', fdcId: BREAD_FDC },
      services,
    );
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(row).toMatchObject({ name: 'Bread', source: 'usda', kcal: FAKE_USDA_FOODS[6].per100g.kcal });
  });

  it('applyMatch usda with no USDA or an unknown food is Food not found', async () => {
    const target = { ingredientId: null, name: 'Bread', state: 'raw' as const };
    await expect(
      applyMatch(db, userId, target, { kind: 'usda', fdcId: BREAD_FDC }, { ai: services.ai, usda: null }),
    ).rejects.toEqual(new NotFoundError('Food'));
    await expect(applyMatch(db, userId, target, { kind: 'usda', fdcId: 1 }, services)).rejects.toEqual(
      new NotFoundError('Food'),
    );
  });

  it('applyMatch saved returns that id', async () => {
    const row = await make('Rice');
    const id = await applyMatch(
      db,
      userId,
      { ingredientId: null, name: 'Rice', state: 'raw' },
      { kind: 'saved', id: row.id },
      services,
    );
    expect(id).toBe(row.id);
  });

  it("applyMatch rejects another owner's id", async () => {
    const other = await addOtherUser(db);
    const theirs = await make('Rice', 'raw', other);
    await expect(
      applyMatch(db, userId, { ingredientId: null, name: 'Rice', state: 'raw' }, { kind: 'saved', id: theirs.id }, services),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      applyMatch(db, userId, { ingredientId: null, name: 'Rice', state: 'raw' }, { kind: 'saved', id: 'nope' }, services),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('label values in kJ', async () => {
    const id = await applyLabel(
      db,
      userId,
      { ingredientId: null, name: 'Sweet chilli sauce', state: 'na' },
      { value: 1046, unit: 'kj', proteinG: 5, carbsG: 40, fatG: 8 },
    );
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(row.kcal).toBeCloseTo(250, 0);
    expect(Math.abs(row.kcal - 250)).toBeLessThan(0.1);
    expect(row).toMatchObject({ source: 'label', kind: 'packaged', name: 'Sweet chilli sauce (pack)' });
  });

  it('label updates a non-USDA ingredient in place', async () => {
    const row = await make('Wrap');
    const id = await applyLabel(
      db,
      userId,
      { ingredientId: row.id, name: 'Wrap', state: 'raw' },
      { value: 300, unit: 'kcal', proteinG: 8, carbsG: 50, fatG: 6 },
    );
    expect(id).toBe(row.id);
    const [after] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(after).toMatchObject({ kcal: 300, source: 'label', kind: 'packaged', name: 'Wrap' });
  });

  it('label leaves a wrongly matched ingredient alone and fixes the one named after the line', async () => {
    const sauce = await make('sweet chilli sauce', 'na');
    const label = { value: 300, unit: 'kcal' as const, proteinG: 1, carbsG: 60, fatG: 2 };
    const id = await applyLabel(db, userId, { ingredientId: sauce.id, name: 'Woolworths sweet chilli sauce', state: 'na' }, label);
    expect(id).not.toBe(sauce.id);
    const [kept] = await db.select().from(ingredient).where(eq(ingredient.id, sauce.id));
    expect(kept).toMatchObject({ name: 'sweet chilli sauce', kcal: 100, source: 'estimate' });
    const [made] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(made).toMatchObject({ name: 'Woolworths sweet chilli sauce', kcal: 300, source: 'label', kind: 'packaged' });

    // The line-named ingredient already exists: it takes the label values.
    const again = await applyLabel(
      db,
      userId,
      { ingredientId: sauce.id, name: 'woolworths sweet chilli sauce', state: 'na' },
      { ...label, value: 280 },
    );
    expect(again).toBe(id);
    const [updated] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(updated.kcal).toBe(280);
    expect(await db.select().from(ingredient)).toHaveLength(2);
  });

  it('label on a wrong match whose line-named ingredient is from USDA makes a pack ingredient', async () => {
    const wrong = await make('rye bread');
    const bread = await applyMatch(
      db,
      userId,
      { ingredientId: null, name: 'bread', state: 'raw' },
      { kind: 'usda', fdcId: BREAD_FDC },
      services,
    );
    const id = await applyLabel(
      db,
      userId,
      { ingredientId: wrong.id, name: 'bread', state: 'raw' },
      { value: 240, unit: 'kcal', proteinG: 9, carbsG: 44, fatG: 3 },
    );
    expect(id).not.toBe(bread);
    expect(id).not.toBe(wrong.id);
    const [pack] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(pack).toMatchObject({ name: 'bread (pack)', source: 'label' });
    const [usda] = await db.select().from(ingredient).where(eq(ingredient.id, bread));
    expect(usda).toMatchObject({ source: 'usda', kcal: 252 });
    const [rye] = await db.select().from(ingredient).where(eq(ingredient.id, wrong.id));
    expect(rye).toMatchObject({ source: 'estimate', kcal: 100 });
  });

  it('label on a USDA food makes a separate pack ingredient', async () => {
    const bread = await applyMatch(
      db,
      userId,
      { ingredientId: null, name: 'bread', state: 'raw' },
      { kind: 'usda', fdcId: BREAD_FDC },
      services,
    );
    const id = await applyLabel(
      db,
      userId,
      { ingredientId: bread, name: 'bread', state: 'raw' },
      { value: 240, unit: 'kcal', proteinG: 9, carbsG: 44, fatG: 3 },
    );
    expect(id).not.toBe(bread);
    const [orig] = await db.select().from(ingredient).where(eq(ingredient.id, bread));
    expect(orig).toMatchObject({ source: 'usda', kcal: 252 });
    const [pack] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(pack).toMatchObject({ name: 'bread (pack)', source: 'label', kcal: 240 });
  });

  it('label rejects bad values by field', async () => {
    const target = { ingredientId: null, name: 'X', state: 'na' as const };
    const err = await applyLabel(db, userId, target, {
      value: 951,
      unit: 'kcal',
      proteinG: 101,
      carbsG: -1,
      fatG: 1,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(Object.keys(err.fields).sort()).toEqual(['carbsG', 'proteinG', 'value']);
    const totals = await applyLabel(db, userId, target, {
      value: 400,
      unit: 'kcal',
      proteinG: 50,
      carbsG: 50,
      fatG: 50,
    }).catch((e) => e);
    expect(Object.keys(totals.fields)).toEqual(['value']);
    expect(await db.select().from(ingredient)).toHaveLength(0);
  });

  const stubUsda = (foods: { fdcId: number; description: string; per100g: typeof per100g }[]): MealServices => ({
    ai: services.ai,
    usda: { search: async () => foods, get: async (id) => foods.find((f) => f.fdcId === id) ?? null },
  });
  const lard = { fdcId: 1, description: 'Lard', per100g: { kcal: 960, proteinG: 0, carbsG: 0, fatG: 100, fibreG: null } };
  const salt = { fdcId: 2, description: 'Salt, table', per100g: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: null } };

  it('searchFoods drops USDA foods that fail the limits but keeps 0 kcal ones', async () => {
    const found = await searchFoods(db, userId, 'salt', stubUsda([lard, salt]));
    expect(found.map((f) => f.name)).toEqual(['Salt, table']);
  });

  it('applyMatch rejects a USDA food that fails the limits', async () => {
    const err = await applyMatch(
      db,
      userId,
      { ingredientId: null, name: 'Lard', state: 'raw' },
      { kind: 'usda', fdcId: 1 },
      stubUsda([lard]),
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields).toEqual({ form: "That food's figures look wrong. Choose another." });
    expect(await db.select().from(ingredient)).toHaveLength(0);
  });

  it('applyMatch accepts a 0 kcal USDA food', async () => {
    const id = await applyMatch(
      db,
      userId,
      { ingredientId: null, name: 'Salt', state: 'na' },
      { kind: 'usda', fdcId: 2 },
      stubUsda([salt]),
    );
    const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
    expect(row.kcal).toBe(0);
  });

  it('label energy message speaks in kJ when the owner typed kJ', async () => {
    const err = await applyLabel(
      db,
      userId,
      { ingredientId: null, name: 'X', state: 'na' },
      { value: 4000, unit: 'kj', proteinG: 1, carbsG: 1, fatG: 1 },
    ).catch((e) => e);
    expect(err.fields.value).toBe('Enter energy from 0 up to 3,974 kJ per 100 g.');
  });

  it('deleteIfUnused keeps a used ingredient and removes an unused one', async () => {
    const used = await make('Rice');
    const unused = await make('Beans');
    const [r] = await db.insert(recipe).values({ userId, name: 'R', portions: 1, ingredientText: 'rice' }).returning();
    await db.insert(recipeLine).values({
      recipeId: r.id,
      position: 0,
      sourceText: 'rice',
      name: 'Rice',
      state: 'raw',
      ingredientId: used.id,
    });
    await deleteIfUnused(db, userId, used.id);
    await deleteIfUnused(db, userId, unused.id);
    const left = await db.select().from(ingredient);
    expect(left.map((i) => i.id)).toEqual([used.id]);
  });
  describe('saveLabelFood', () => {
    const label = { value: 400, unit: 'kcal' as const, proteinG: 10, carbsG: 50, fatG: 5 };

    it('creates a label, packaged, na row and updates it on a second save', async () => {
      const id = await saveLabelFood(db, userId, 'Test muesli', label);
      const again = await saveLabelFood(db, userId, ' test  muesli ', { ...label, value: 450 });
      expect(again).toBe(id);
      const rows = await db.select().from(ingredient);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ source: 'label', kind: 'packaged', state: 'na', kcal: 450, usdaFdcId: null });
    });

    it('saves beside a USDA food of the same name and leaves it unchanged', async () => {
      const usda = await createIngredient(db, userId, {
        name: 'oil',
        state: 'na',
        kind: 'generic',
        per100g: { kcal: 884, proteinG: 0, carbsG: 0, fatG: 100, fibreG: null },
        source: 'usda',
        usdaFdcId: 123,
      });
      const id = await saveLabelFood(db, userId, 'oil', { value: 800, unit: 'kcal', proteinG: 0, carbsG: 0, fatG: 90 });
      expect(id).not.toBe(usda.id);
      const rows = await db.select().from(ingredient);
      expect(rows.map((r) => r.name).sort()).toEqual(['oil', 'oil (pack)']);
      expect((await getIngredients(db, userId, [usda.id])).get(usda.id)?.kcal).toBe(884);
    });

    it('keeps the pack name within 200 characters', async () => {
      const long = 'a'.repeat(200);
      await createIngredient(db, userId, { name: long, state: 'na', kind: 'generic', per100g, source: 'usda', usdaFdcId: 5 });
      const id = await saveLabelFood(db, userId, long, label);
      const row = (await getIngredients(db, userId, [id])).get(id);
      expect(row?.name).toBe(`${'a'.repeat(193)} (pack)`);
      expect(row?.name.length).toBeLessThanOrEqual(200);
    });

    it('a rescan with a blank fibre box keeps the figure the food has', async () => {
      const id = await saveLabelFood(db, userId, 'Muesli', { ...label, fibreG: 10.7 });
      await saveLabelFood(db, userId, 'Muesli', { ...label, value: 410, fibreG: null });
      expect((await getIngredients(db, userId, [id])).get(id)).toMatchObject({ kcal: 410, fibreG: 10.7 });
    });

    it('refuses typed fibre out of range by field', async () => {
      const err = await saveLabelFood(db, userId, 'Muesli', { ...label, fibreG: 101 }).catch((e) => e);
      expect(err.fields).toEqual({ fibreG: 'Fibre per 100 g must be between 0 and 100 g.' });
    });

    it('label values over an estimate drop its fibre unless it was 0', async () => {
      for (const [name, had, want] of [['stew', 3, null], ['steak', 0, 0]] as const) {
        const food = await createIngredient(db, userId, {
          name,
          state: 'raw',
          kind: 'generic',
          per100g: { ...per100g, fibreG: had },
          source: 'estimate',
        });
        await applyLabel(db, userId, { ingredientId: food.id, name, state: 'raw' }, label);
        expect((await getIngredients(db, userId, [food.id])).get(food.id)).toMatchObject({ source: 'label', fibreG: want });
      }
    });

    it('a match to another source clears the memory of a lookup, a rescan of the same label does not', async () => {
      const id = await saveLabelFood(db, userId, 'Bread', label);
      const row = async () => (await getIngredients(db, userId, [id])).get(id)!;
      await db.update(ingredient).set({ fibreCheckedAt: new Date() }).where(eq(ingredient.id, id));
      await saveLabelFood(db, userId, 'Bread', { ...label, value: 410 });
      expect((await row()).fibreCheckedAt).not.toBeNull();
      await applyMatch(db, userId, { ingredientId: id, name: 'Bread', state: 'na' }, { kind: 'usda', fdcId: BREAD_FDC }, services);
      expect(await row()).toMatchObject({ source: 'usda', fibreG: 6, fibreCheckedAt: null });
    });

    it('picking the same USDA food again keeps a fibre figure USDA does not give', async () => {
      const usda = {
        search: async () => [],
        get: async (fdcId: number) => ({ fdcId, description: 'Chicken', dataType: 'Foundation', per100g }),
      };
      const pick = (id: string, fdcId: number) =>
        applyMatch(db, userId, { ingredientId: id, name: 'Chicken', state: 'raw' }, { kind: 'usda', fdcId }, { ...services, usda });
      const { id } = await createIngredient(db, userId, {
        name: 'Chicken',
        state: 'raw',
        kind: 'generic',
        per100g: { ...per100g, fibreG: 4.1 },
        source: 'usda',
        usdaFdcId: 5,
      });
      const checked = new Date('2026-12-30T04:00:00Z');
      await db.update(ingredient).set({ fibreCheckedAt: checked }).where(eq(ingredient.id, id));
      const row = async () => (await getIngredients(db, userId, [id])).get(id);
      expect(await pick(id, 5)).toBe(id);
      expect(await row()).toMatchObject({ fibreG: 4.1, fibreCheckedAt: checked });
      await pick(id, 6);
      expect(await row()).toMatchObject({ usdaFdcId: 6, fibreG: null, fibreCheckedAt: null });
    });

    it('rejects a blank name', async () => {
      await expect(saveLabelFood(db, userId, '   ', label)).rejects.toSatisfy(
        (e) => e instanceof ValidationError && 'name' in e.fields,
      );
    });
  });

  describe('serving', () => {
    const LABEL = { value: 1490, unit: 'kj' as const, proteinG: 11, carbsG: 68, fatG: 2 };

    it('saveLabelFood keeps the serving it is given', async () => {
      const id = await saveLabelFood(db, userId, 'Weet-Bix', LABEL, { servingG: 45, servingName: ' 2 biscuits ' });
      const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
      expect(row).toMatchObject({ servingG: 45, servingName: '2 biscuits', source: 'label' });
    });

    it('a later save with no serving keeps the saved serving', async () => {
      await saveLabelFood(db, userId, 'Weet-Bix', LABEL, { servingG: 45, servingName: '2 biscuits' });
      const id = await saveLabelFood(db, userId, 'weet-bix', { ...LABEL, proteinG: 12 }, { servingG: null, servingName: null });
      const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
      expect(row).toMatchObject({ servingG: 45, servingName: '2 biscuits', proteinG: 12 });
    });

    it('saveLabelFood with no serving stores nulls, and refuses a bad serving', async () => {
      const id = await saveLabelFood(db, userId, 'Rusks', LABEL);
      const [row] = await db.select().from(ingredient).where(eq(ingredient.id, id));
      expect(row).toMatchObject({ servingG: null, servingName: null });
      await expect(
        saveLabelFood(db, userId, 'Bad', LABEL, { servingG: 0, servingName: null }),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('checkServing limits grams and name, and drops a name without grams', () => {
      expect(checkServing({ servingG: null, servingName: '1 bar' })).toEqual({ servingG: null, servingName: null });
      expect(checkServing({ servingG: 40, servingName: '  ' })).toEqual({ servingG: 40, servingName: null });
      expect(() => checkServing({ servingG: 0, servingName: null })).toThrow(ValidationError);
      expect(() => checkServing({ servingG: 5001, servingName: null })).toThrow(ValidationError);
      expect(() => checkServing({ servingG: 40, servingName: 'x'.repeat(41) })).toThrow(ValidationError);
    });

    it('checkServing carries the exact copy on the right field', () => {
      const fieldsOf = (s: Parameters<typeof checkServing>[0]) => {
        try {
          checkServing(s);
        } catch (e) {
          return (e as ValidationError).fields;
        }
        return null;
      };
      expect(fieldsOf({ servingG: 0, servingName: null })).toEqual({
        servingG: 'Enter a serving size above 0, up to 5,000 g.',
      });
      expect(fieldsOf({ servingG: 40, servingName: 'x'.repeat(41) })).toEqual({
        servingName: 'Keep the serving name to 40 characters.',
      });
    });
  });
});
