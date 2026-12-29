import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { restaurant, restaurantDish } from '@/db/schema';
import type { CheckedDish, DishView } from '@/domain/eating-out';
import { closeTestDbs } from '@/db/test-db';
import { NotFoundError, ValidationError } from '../errors';
import { addOtherUser, setup } from '../test-helpers';
import { checkDishes, correctDish, DISH_GONE, KCAL_MESSAGE, saveDish, setDishHidden } from './dishes';
import { findRestaurant, loadRestaurant, lookupMenu, refreshMenu, type LookupResult } from './menus';
import { MalformedAnswerError, type RawCheck, type RestaurantAi } from './restaurant-ai';
import { createFakeRestaurantAi } from './restaurant-ai-fake';

afterEach(closeTestDbs);

const NOW = new Date('2026-12-16T10:00:00Z');
const LATER = new Date('2026-12-20T10:00:00Z');
const signal = () => new AbortController().signal;
const BLANK = { proteinG: null, carbsG: null, fatG: null, fibreG: null };
const JOES = { name: 'Joes' };

const PRAWN_CURRY: CheckedDish = {
  name: 'Prawn curry',
  comesWith: 'rice',
  type: 'main',
  figure: { kcal: 800, proteinG: 40, carbsG: 70, fatG: 40, fibreG: null },
};

function readyId(result: LookupResult): string {
  if (result.status !== 'ready') throw new Error(`expected ready, got ${result.status}`);
  return result.restaurantId;
}

async function steers(db: Db, userId: string): Promise<string> {
  return readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
}

async function dishNamed(db: Db, userId: string, restaurantId: string, name: string): Promise<DishView> {
  const dish = (await loadRestaurant(db, userId, restaurantId)).dishes.find((d) => d.name === name);
  if (!dish) throw new Error(`no dish named ${name}`);
  return dish;
}

async function rowCounts(db: Db): Promise<{ restaurants: number; dishes: number }> {
  const restaurants = await db.select().from(restaurant);
  const dishes = await db.select().from(restaurantDish);
  return { restaurants: restaurants.length, dishes: dishes.length };
}

/** The fake, with every `check` input kept. */
function capturingAi(): { ai: RestaurantAi & { calls: string[] }; inputs: Parameters<RestaurantAi['check']>[0][] } {
  const fake = createFakeRestaurantAi();
  const inputs: Parameters<RestaurantAi['check']>[0][] = [];
  return {
    inputs,
    ai: {
      ...fake,
      async check(input, s) {
        inputs.push(input);
        return fake.check(input, s);
      },
    },
  };
}

/** An AI whose `check` gives these entries. */
function answering(entries: RawCheck[]): RestaurantAi & { calls: string[] } {
  const fake = createFakeRestaurantAi();
  return {
    ...fake,
    async check() {
      fake.calls.push('check');
      return entries;
    },
  };
}

function rawCheck(key: number, over: Partial<RawCheck> = {}): RawCheck {
  return {
    key,
    savedRef: null,
    name: 'Prawn curry',
    comesWith: null,
    type: 'main',
    kcal: 800,
    proteinG: 40,
    carbsG: 70,
    fatG: 40,
    fibreG: null,
    lighter: null,
    ...over,
  };
}

function hasKey(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((v) => hasKey(v, key));
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([k, v]) => k === key || hasKey(v, key));
}

describe('saveDish', () => {
  it('a typed dish is added to a saved menu once', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const first = await saveDish(db, userId, { id }, { checked: PRAWN_CURRY }, LATER);
    expect(first.restaurantId).toBe(id);
    expect(first.restaurantName).toBe('Steers');
    expect(first.dish).toMatchObject({
      name: 'Prawn curry',
      comesWith: 'rice',
      type: 'main',
      figure: PRAWN_CURRY.figure,
      basis: 'estimate',
      rejectedKcal: null,
      sourceUrl: null,
      hidden: false,
      addedByOwner: true,
    });
    const again = await saveDish(
      db,
      userId,
      { name: 'STEERS' },
      { checked: { ...PRAWN_CURRY, name: ' prawn  CURRY ', figure: { ...PRAWN_CURRY.figure, kcal: 999 } } },
      LATER,
    );
    expect(again.dish).toEqual(first.dish);
    expect(await rowCounts(db)).toEqual({ restaurants: 1, dishes: 8 });
  });

  it('a dish already on the menu comes back unchanged', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const ribs = await dishNamed(db, userId, id, 'Ribs 400 g');
    const saved = await saveDish(
      db,
      userId,
      { id },
      { checked: { name: 'ribs 400 g', comesWith: null, type: 'main', figure: PRAWN_CURRY.figure } },
      LATER,
    );
    expect(saved.dish).toEqual(ribs);
    expect(await saveDish(db, userId, { id }, { dishId: ribs.id }, LATER)).toEqual({
      restaurantId: id,
      restaurantName: 'Steers',
      dish: ribs,
    });
  });

  it('a typed restaurant is saved without a menu', async () => {
    const { db, userId } = await setup();
    const saved = await saveDish(db, userId, { name: '  Joes ' }, { checked: PRAWN_CURRY }, NOW);
    expect(saved.restaurantName).toBe('Joes');
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, saved.restaurantId));
    expect(row).toMatchObject({ userId, name: 'Joes', normName: 'joes', typedName: 'joes', menuReadAt: null });
    expect(row.lastUsedAt.toISOString()).toBe(NOW.toISOString());
    expect(await findRestaurant(db, userId, 'joes')).toBe(saved.restaurantId);
  });

  it('two saves at once make one restaurant', async () => {
    const { db, userId } = await setup();
    const [a, b] = await Promise.all([
      saveDish(db, userId, { name: 'Joes' }, { checked: PRAWN_CURRY }, NOW),
      saveDish(db, userId, { name: 'joes' }, { checked: { ...PRAWN_CURRY, name: 'Lamb curry' } }, NOW),
    ]);
    expect(a.restaurantId).toBe(b.restaurantId);
    expect(await rowCounts(db)).toEqual({ restaurants: 1, dishes: 2 });
  });

  it('the save that loses the race gives the stored name', async () => {
    const { db, userId } = await setup();
    const [a, b] = await Promise.all([
      saveDish(db, userId, { name: 'Joes' }, { checked: PRAWN_CURRY }, NOW),
      saveDish(db, userId, { name: 'JOES' }, { checked: { ...PRAWN_CURRY, name: 'Lamb curry' } }, NOW),
    ]);
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, a.restaurantId));
    expect(b.restaurantId).toBe(a.restaurantId);
    expect([a.restaurantName, b.restaurantName]).toEqual([row.name, row.name]);
  });

  it('a dish that is gone, or from another restaurant, is refused', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const joes = await saveDish(db, userId, { name: 'Joes' }, { checked: PRAWN_CURRY }, NOW);
    const gone = expect.objectContaining({ fields: { form: DISH_GONE } });
    await expect(saveDish(db, userId, { id }, { dishId: joes.dish.id }, NOW)).rejects.toEqual(gone);
    await expect(saveDish(db, userId, { id }, { dishId: 'not-an-id' }, NOW)).rejects.toEqual(gone);
    await expect(
      saveDish(db, userId, { id }, { dishId: '00000000-0000-4000-8000-000000000000' }, NOW),
    ).rejects.toEqual(gone);
    await expect(saveDish(db, userId, { name: 'Kauai' }, { dishId: joes.dish.id }, NOW)).rejects.toEqual(gone);
    expect(await findRestaurant(db, userId, 'kauai')).toBeNull();
  });

  it('a tampered typed dish or restaurant name is refused before anything is written', async () => {
    const { db, userId } = await setup();
    const bad: unknown[] = [
      { ...PRAWN_CURRY, name: 'x'.repeat(121) },
      { ...PRAWN_CURRY, name: ' . ' },
      { ...PRAWN_CURRY, comesWith: 'y'.repeat(201) },
      { ...PRAWN_CURRY, type: 'soup' },
      { ...PRAWN_CURRY, figure: { ...PRAWN_CURRY.figure, kcal: 0 } },
      { ...PRAWN_CURRY, figure: { ...PRAWN_CURRY.figure, kcal: 4001 } },
      { ...PRAWN_CURRY, figure: { ...PRAWN_CURRY.figure, proteinG: 1001 } },
      { ...PRAWN_CURRY, figure: { ...PRAWN_CURRY.figure, fatG: null } },
      null,
    ];
    for (const checked of bad) {
      await expect(
        saveDish(db, userId, { name: 'Joes' }, { checked: checked as CheckedDish }, NOW),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(saveDish(db, userId, { name: '!!' }, { checked: PRAWN_CURRY }, NOW)).rejects.toEqual(
      expect.objectContaining({ fields: { restaurant: 'Enter a restaurant name.' } }),
    );
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });
});

describe('correctDish', () => {
  it('a corrected figure sticks', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const burger = await dishNamed(db, userId, id, 'Burger & Chips');
    expect(burger.rejectedKcal).toBe(299);

    const result = await correctDish(db, userId, { id }, { dishId: burger.id }, { kcal: 820, ...BLANK }, LATER);
    expect(result).toEqual({ restaurantId: id, dishId: burger.id });

    const check = async () => {
      const after = await dishNamed(db, userId, id, 'Burger & Chips');
      expect(after.basis).toBe('owner');
      expect(after.rejectedKcal).toBeNull();
      expect(after.figure.kcal).toBe(820);
      expect(after.figure.proteinG).toBeCloseTo((35 * 820) / 900, 6);
      expect(after.figure.carbsG).toBeCloseTo((95 * 820) / 900, 6);
      expect(after.figure.fatG).toBeCloseTo((42 * 820) / 900, 6);
    };
    await check();
    expect(readyId(await refreshMenu(db, userId, createFakeRestaurantAi(), id, signal(), LATER))).toBe(id);
    await check();
  });

  it('typed macros are kept as typed', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const ribs = await dishNamed(db, userId, id, 'Ribs 400 g');
    const typed = { kcal: 1000, proteinG: 80, carbsG: null, fatG: 0, fibreG: null };
    await correctDish(db, userId, { id }, { dishId: ribs.id }, typed, LATER);
    const after = await dishNamed(db, userId, id, 'Ribs 400 g');
    expect(after.figure).toMatchObject({ kcal: 1000, proteinG: 80, fatG: 0 });
    expect(after.figure.fibreG).toBeCloseTo((2 * 1000) / 1200, 6);
    expect(after.figure.carbsG).toBeCloseTo(50, 6);
  });

  it('scales fibre left blank and keeps fibre typed', async () => {
    const { db, userId } = await setup();
    const checked = { ...PRAWN_CURRY, figure: { ...PRAWN_CURRY.figure, fibreG: 8 } };
    const { restaurantId, dishId } = await correctDish(db, userId, JOES, { checked }, { ...BLANK, kcal: 400 }, NOW);
    expect((await dishNamed(db, userId, restaurantId, 'Prawn curry')).figure.fibreG).toBe(4);
    // A page from before fibre sends no such key.
    const oldPage = { kcal: 200, proteinG: null, carbsG: null, fatG: null } as Parameters<typeof correctDish>[4];
    await correctDish(db, userId, { id: restaurantId }, { dishId }, oldPage, NOW);
    expect((await dishNamed(db, userId, restaurantId, 'Prawn curry')).figure.fibreG).toBe(2);
    await correctDish(db, userId, { id: restaurantId }, { dishId }, { ...BLANK, kcal: 200, fibreG: 7.5 }, NOW);
    expect((await dishNamed(db, userId, restaurantId, 'Prawn curry')).figure.fibreG).toBe(7.5);
    await expect(
      correctDish(db, userId, { id: restaurantId }, { dishId }, { ...BLANK, kcal: 200, fibreG: 1001 }, NOW),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('correcting a typed dish saves the restaurant without a menu', async () => {
    const { db, userId } = await setup();
    const result = await correctDish(db, userId, JOES, { checked: PRAWN_CURRY }, { kcal: 700, ...BLANK }, NOW);
    const view = await loadRestaurant(db, userId, result.restaurantId);
    expect(view.name).toBe('Joes');
    expect(view.menuDay).toBeNull();
    expect(view.dishes).toHaveLength(1);
    expect(view.dishes[0]).toMatchObject({
      id: result.dishId,
      name: 'Prawn curry',
      addedByOwner: true,
      basis: 'owner',
      rejectedKcal: null,
    });
    expect(view.dishes[0].figure).toEqual({ kcal: 700, proteinG: 35, carbsG: 70 * (700 / 800), fatG: 35, fibreG: null });
  });

  it('figures outside 1 to 4,000 are refused', async () => {
    const { db, userId } = await setup();
    for (const kcal of [0, 4001, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        correctDish(db, userId, JOES, { checked: PRAWN_CURRY }, { kcal, ...BLANK }, NOW),
      ).rejects.toEqual(expect.objectContaining({ fields: { kcal: KCAL_MESSAGE } }));
    }
    await expect(
      correctDish(db, userId, JOES, { checked: PRAWN_CURRY }, { kcal: 700, ...BLANK, proteinG: 1001 }, NOW),
    ).rejects.toEqual(expect.objectContaining({ fields: { proteinG: expect.any(String) } }));
    await expect(
      correctDish(db, userId, JOES, { checked: PRAWN_CURRY }, { kcal: 700, ...BLANK, fatG: -1, fibreG: null }, NOW),
    ).rejects.toEqual(expect.objectContaining({ fields: { fatG: expect.any(String) } }));
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
    const result = await correctDish(db, userId, JOES, { checked: PRAWN_CURRY }, { kcal: 4000, ...BLANK }, NOW);
    expect((await loadRestaurant(db, userId, result.restaurantId)).dishes[0].figure.kcal).toBe(4000);
  });

  it('a dish that is gone writes nothing', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const chips = await dishNamed(db, userId, id, 'Chips');
    await expect(
      correctDish(db, userId, JOES, { dishId: chips.id }, { kcal: 700, ...BLANK }, NOW),
    ).rejects.toEqual(expect.objectContaining({ fields: { form: DISH_GONE } }));
    expect(await rowCounts(db)).toEqual({ restaurants: 1, dishes: 7 });
  });
});

describe('setDishHidden', () => {
  it('hiding and bringing back', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const shake = await dishNamed(db, userId, id, 'Milkshake');
    await setDishHidden(db, userId, shake.id, true);
    expect((await dishNamed(db, userId, id, 'Milkshake')).hidden).toBe(true);
    expect((await dishNamed(db, userId, id, 'Chips')).hidden).toBe(false);
    await setDishHidden(db, userId, shake.id, false);
    expect((await dishNamed(db, userId, id, 'Milkshake')).hidden).toBe(false);
  });

  it('a missing or malformed dish is not found', async () => {
    const { db, userId } = await setup();
    await expect(setDishHidden(db, userId, 'not-an-id', true)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      setDishHidden(db, userId, '00000000-0000-4000-8000-000000000000', true),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('checkDishes', () => {
  it('checking matches the saved dish and adds a lighter way', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const king = await dishNamed(db, userId, id, 'King burger');
    const ribs = await dishNamed(db, userId, id, 'Ribs 400 g');
    expect(king.figure).toEqual({ kcal: 1150, proteinG: 48, carbsG: 100, fatG: 60, fibreG: 6 });
    expect(ribs.figure).toEqual({ kcal: 1200, proteinG: 70, carbsG: 60, fatG: 75, fibreG: 2 });
    const before = await rowCounts(db);

    for (const where of [{ id }, { name: 'Steers' }]) {
      const ai = createFakeRestaurantAi();
      const result = await checkDishes(db, userId, ai, where, 'king burger and chips, ribs', signal());
      expect(ai.calls).toEqual(['check']);
      expect(result).toEqual({
        rows: [
          {
            dishId: king.id,
            dish: { name: 'King burger', comesWith: 'chips', type: 'main', figure: king.figure },
            lighter: { change: 'skip the chips', saves: { kcal: 380, proteinG: 4, carbsG: 48, fatG: 19, fibreG: 4 } },
          },
          {
            dishId: ribs.id,
            dish: { name: 'Ribs 400 g', comesWith: null, type: 'main', figure: ribs.figure },
            lighter: null,
          },
        ],
        missed: [],
      });
    }
    expect(await rowCounts(db)).toEqual(before);
  });

  it('a match carries the figure in use, not the menu one', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const ribs = await dishNamed(db, userId, id, 'Ribs 400 g');
    await correctDish(db, userId, { id }, { dishId: ribs.id }, { kcal: 1000, ...BLANK }, NOW);
    const { rows } = await checkDishes(db, userId, createFakeRestaurantAi(), { id }, 'ribs', signal());
    expect(rows[0].dishId).toBe(ribs.id);
    expect(rows[0].dish.figure.kcal).toBe(1000);
  });

  it('a typed dish named like a saved one is that saved dish, with the figure that gets logged', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const ribs = await dishNamed(db, userId, id, 'Ribs 400 g');
    await correctDish(db, userId, { id }, { dishId: ribs.id }, { kcal: 1300, ...BLANK }, NOW);
    const saved = await dishNamed(db, userId, id, 'Ribs 400 g');
    const before = await rowCounts(db);
    // The model leaves savedRef out but names the dish as the menu does, with its own estimate.
    const byName = answering([rawCheck(0, { savedRef: null, name: 'ribs 400 G', kcal: 1600 })]);
    const byTyped = answering([rawCheck(0, { savedRef: 42, name: null, kcal: 1600 })]);
    for (const ai of [byName, byTyped]) {
      const { rows, missed } = await checkDishes(db, userId, ai, { id }, 'Ribs 400 g', signal());
      expect(missed).toEqual([]);
      expect(rows).toEqual([
        { dishId: ribs.id, dish: { name: 'Ribs 400 g', comesWith: null, type: 'main', figure: saved.figure }, lighter: null },
      ]);
      expect(rows[0].dish.figure.kcal).toBe(1300);
      // Logging the row gives the same dish and figure.
      const logged = await db.transaction((tx) => saveDish(tx, userId, { id }, { dishId: rows[0].dishId ?? '' }, NOW));
      expect(logged.dish.figure).toEqual(rows[0].dish.figure);
    }
    expect(await rowCounts(db)).toEqual(before);
  });

  it('the AI is never sent a figure', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    await setDishHidden(db, userId, (await dishNamed(db, userId, id, 'Milkshake')).id, true);
    const { ai, inputs } = capturingAi();
    await checkDishes(db, userId, ai, { id }, 'king burger and chips\nribs', signal());
    expect(inputs).toHaveLength(1);
    const [input] = inputs;
    expect(hasKey(input, 'kcal')).toBe(false);
    expect(input.restaurant).toBe('Steers');
    expect(input.typed).toEqual([
      { key: 0, text: 'king burger and chips' },
      { key: 1, text: 'ribs' },
    ]);
    expect(input.saved).toHaveLength(7);
    expect(input.saved.map((s) => s.name)).toContain('Milkshake');
    for (const s of input.saved) expect(Object.keys(s).sort()).toEqual(['comesWith', 'name', 'ref']);
    expect(new Set(input.saved.map((s) => s.ref)).size).toBe(7);
  });

  it('checking works with no saved restaurant and saves nothing', async () => {
    const { db, userId } = await setup();
    const { ai, inputs } = capturingAi();
    const result = await checkDishes(db, userId, ai, { name: ' Joes ' }, 'prawn curry', signal());
    expect(result).toEqual({
      rows: [
        {
          dishId: null,
          dish: { name: 'prawn curry', comesWith: null, type: 'main', figure: { ...PRAWN_CURRY.figure, fibreG: 5 } },
          lighter: null,
        },
      ],
      missed: [],
    });
    expect(inputs[0]).toEqual({ restaurant: 'Joes', typed: [{ key: 0, text: 'prawn curry' }], saved: [] });
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });

  it('a dish the AI leaves out is named', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const result = await checkDishes(db, userId, createFakeRestaurantAi(), { id }, 'mystery, ribs', signal());
    expect(result.missed).toEqual(['mystery']);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].dish.name).toBe('Ribs 400 g');
  });

  it('an unusable answer falls back to the typed text or is named', async () => {
    const { db, userId } = await setup();
    const ai = answering([
      rawCheck(0, { savedRef: 99, name: '  ', type: 'soup', comesWith: '  ' }),
      rawCheck(1, { kcal: 0 }),
      rawCheck(2, { kcal: 900, proteinG: null }),
      rawCheck(3, { lighter: { change: '  ', kcal: 100, proteinG: 1, carbsG: 1, fatG: 1, fibreG: null } }),
      rawCheck(4, { lighter: { change: 'x'.repeat(81), kcal: 100, proteinG: 1, carbsG: 1, fatG: 1, fibreG: null } }),
      rawCheck(0, { name: 'A repeat that is ignored' }),
    ]);
    const text = 'curry one, curry two, curry three, curry four, curry five';
    const result = await checkDishes(db, userId, ai, JOES, text, signal());
    expect(result.missed).toEqual(['curry two', 'curry three']);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]).toEqual({
      dishId: null,
      dish: { name: 'curry one', comesWith: null, type: 'main', figure: PRAWN_CURRY.figure },
      lighter: null,
    });
    expect(result.rows[1].lighter).toBeNull();
    expect(result.rows[2].lighter).toBeNull();
  });

  it('gives a checked dish and its lighter way the AI\u2019s fibre, or none', async () => {
    const { db, userId } = await setup();
    const run = async (fibreG: number | null, saves: number | null) => {
      const lighter = { change: 'no sauce', kcal: 120, proteinG: null, carbsG: 10, fatG: 8, fibreG: saves };
      const entry = rawCheck(0, { fibreG, lighter });
      const [row] = (await checkDishes(db, userId, answering([entry]), JOES, 'prawn curry', signal())).rows;
      return [row.dish.figure.fibreG, row.lighter?.saves.fibreG, row.lighter?.saves.proteinG];
    };
    expect(await run(9, 4)).toEqual([9, 4, 0]);
    expect(await run(null, null)).toEqual([null, null, 0]);
    // A figure no dish can have is not known; the dish itself stays.
    expect(await run(1001, -1)).toEqual([null, null, 0]);
  });

  it('a lighter way is kept only with usable figures, blank macros counting as none', async () => {
    const { db, userId } = await setup();
    const lighter = (over: object) =>
      rawCheck(0, { lighter: { change: ' no sauce ', kcal: 120, proteinG: 2, carbsG: 10, fatG: 8, fibreG: null, ...over } });
    const run = async (entry: RawCheck) =>
      (await checkDishes(db, userId, answering([entry]), JOES, 'prawn curry', signal())).rows[0].lighter;
    expect(await run(lighter({}))).toEqual({
      change: 'no sauce',
      saves: { kcal: 120, proteinG: 2, carbsG: 10, fatG: 8, fibreG: null },
    });
    expect(await run(lighter({ proteinG: null, carbsG: null }))).toEqual({
      change: 'no sauce',
      saves: { kcal: 120, proteinG: 0, carbsG: 0, fatG: 8, fibreG: null },
    });
    expect(await run(lighter({ change: 'x'.repeat(80) }))).toMatchObject({ change: 'x'.repeat(80) });
    // The AI often answers with the change to the dish instead of what it saves.
    expect(await run(lighter({ kcal: -350, proteinG: -2, carbsG: -40, fatG: 0, fibreG: -3 }))).toEqual({
      change: 'no sauce',
      saves: { kcal: 350, proteinG: 2, carbsG: 40, fatG: 0, fibreG: 3 },
    });
    // Salad for chips adds fibre, which is not a saving, so what it saves is not known.
    expect(await run(lighter({ kcal: -300, proteinG: -3, carbsG: -40, fatG: -15, fibreG: 2 }))).toEqual({
      change: 'no sauce',
      saves: { kcal: 300, proteinG: 3, carbsG: 40, fatG: 15, fibreG: null },
    });
    expect(await run(lighter({ kcal: -350, proteinG: 2 }))).toBeNull();
    expect(await run(lighter({ kcal: 0 }))).toBeNull();
    expect(await run(lighter({ kcal: null }))).toBeNull();
    expect(await run(lighter({ kcal: 4001 }))).toBeNull();
    expect(await run(lighter({ fatG: 1001 }))).toBeNull();
    expect(await run(lighter({ change: null }))).toBeNull();
  });

  it('a typed dish that cannot be named is named in missed', async () => {
    const { db, userId } = await setup();
    const ai = answering([rawCheck(0, { name: '  ' }), rawCheck(1, { name: null }), rawCheck(2)]);
    const result = await checkDishes(db, userId, ai, JOES, '..., ;\nprawn curry', signal());
    expect(result.missed).toEqual(['...', ';']);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].dish.name).toBe('Prawn curry');
  });

  it('a malformed answer is asked once more', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    let n = 0;
    const ai: RestaurantAi = {
      ...fake,
      async check(input, s) {
        n += 1;
        if (n === 1) throw new MalformedAnswerError();
        return fake.check(input, s);
      },
    };
    const result = await checkDishes(db, userId, ai, { name: 'Joes' }, 'prawn curry', signal());
    expect(result.rows).toHaveLength(1);
    expect(n).toBe(2);
  });

  it('one message for figures out of range', () => {
    expect(KCAL_MESSAGE).toBe('Enter calories from 1 to 4,000 kcal.');
  });

  it('limits', async () => {
    const { db, userId } = await setup();
    const five = 'one, two\nthree,four ,five';
    const cases: [string, string][] = [
      ['', 'Type up to five dishes.'],
      [' , \n ,', 'Type up to five dishes.'],
      [`${five}, six`, 'Type up to five dishes.'],
      ['x'.repeat(301), 'Keep it to 300 characters.'],
    ];
    for (const [text, message] of cases) {
      const ai = createFakeRestaurantAi();
      await expect(checkDishes(db, userId, ai, { name: 'Joes' }, text, signal())).rejects.toEqual(
        expect.objectContaining({ fields: { text: message } }),
      );
      expect(ai.calls).toEqual([]);
    }
    const ai = createFakeRestaurantAi();
    expect((await checkDishes(db, userId, ai, { name: 'Joes' }, five, signal())).rows).toHaveLength(5);
    expect((await checkDishes(db, userId, ai, { name: 'Joes' }, 'x'.repeat(300), signal())).rows).toHaveLength(1);
    await expect(checkDishes(db, userId, ai, { name: '!!' }, 'ribs', signal())).rejects.toBeInstanceOf(ValidationError);
    expect(ai.calls).toEqual(['check', 'check']);
  });
});

describe('owners', () => {
  it('another owner is refused', async () => {
    const { db, userId } = await setup();
    const id = await steers(db, userId);
    const chips = await dishNamed(db, userId, id, 'Chips');
    const before = await loadRestaurant(db, userId, id);
    const other = await addOtherUser(db);
    const ai = createFakeRestaurantAi();

    await expect(setDishHidden(db, other, chips.id, true)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      correctDish(db, other, { id }, { dishId: chips.id }, { kcal: 100, ...BLANK }, NOW),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      correctDish(db, other, { name: 'Steers' }, { dishId: chips.id }, { kcal: 100, ...BLANK }, NOW),
    ).rejects.toEqual(expect.objectContaining({ fields: { form: DISH_GONE } }));
    await expect(saveDish(db, other, { id }, { checked: PRAWN_CURRY }, NOW)).rejects.toBeInstanceOf(NotFoundError);
    await expect(checkDishes(db, other, ai, { id }, 'ribs', signal())).rejects.toBeInstanceOf(NotFoundError);
    expect(ai.calls).toEqual([]);

    expect(await loadRestaurant(db, userId, id)).toEqual(before);
    expect(await rowCounts(db)).toEqual({ restaurants: 1, dishes: 7 });
  });

  it("checking by name never sends another owner's dishes", async () => {
    const { db, userId } = await setup();
    await steers(db, userId);
    const other = await addOtherUser(db);
    const { ai, inputs } = capturingAi();
    const result = await checkDishes(db, other, ai, { name: 'Steers' }, 'ribs', signal());
    expect(inputs[0].saved).toEqual([]);
    expect(result.rows[0].dishId).toBeNull();
  });
});
