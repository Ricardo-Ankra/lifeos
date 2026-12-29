import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/db/client';
import { ingredient } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { createIngredient } from './ingredients';
import { ValidationError } from './errors';
import { MealAiUnavailableError, type MealAi, type ParsedLine, type Resolution, type ResolveItem } from './meal-ai';
import { createFakeMealAi } from './meal-ai-fake';
import type { MealServices } from './meal-services';
import { addOtherUser, setup } from './test-helpers';
import { UsdaUnavailableError, type UsdaClient } from './usda';
import { createFakeUsdaClient } from './usda-fake';
import { workOut } from './work-out';

const fake: MealServices = { ai: createFakeMealAi(), usda: createFakeUsdaClient() };
const per100g = { kcal: 100, proteinG: 10, carbsG: 10, fatG: 1, fibreG: null };

function line(over: Partial<ParsedLine>): ParsedLine {
  return {
    text: 'x',
    name: 'x',
    state: 'raw',
    quantity: null,
    unit: null,
    grams: 100,
    kind: 'generic',
    savedId: null,
    search: null,
    ...over,
  };
}

function stubAi(lines: ParsedLine[], resolve: MealAi['resolve'] = async () => []): MealServices {
  return { ai: { parse: async () => lines, resolve, readPhoto: async () => ({ kind: 'none' }), suggest: async () => [] }, usda: createFakeUsdaClient() };
}

describe('workOut', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeTestDbs();
  });

  const rows = () => db.select().from(ingredient);

  it('a typed raw line finds a saved food of the same name with no raw or cooked form', async () => {
    const saved = await createIngredient(db, userId, {
      name: 'Test muesli',
      state: 'na',
      kind: 'packaged',
      per100g,
      source: 'label',
    });
    const lines = await workOut(
      db,
      userId,
      'x',
      stubAi([line({ name: 'Test muesli', state: 'raw', grams: 50 })]),
      undefined,
      'eaten',
    );
    expect(lines[0].ingredient?.id).toBe(saved.id);
  });

  it('reuses a saved ingredient with no lookup', async () => {
    const saved = await createIngredient(db, userId, {
      name: 'chicken breast',
      state: 'raw',
      kind: 'generic',
      per100g,
      source: 'label',
    });
    const services: MealServices = {
      ai: {
        parse: fake.ai.parse,
        readPhoto: async () => ({ kind: 'none' }),
        suggest: async () => [],
        resolve: async () => {
          throw new Error('resolve must not be called');
        },
      },
      usda: fake.usda,
    };
    const lines = await workOut(db, userId, '200 g chicken breast', services);
    expect(lines).toHaveLength(1);
    expect(lines[0].ingredient?.id).toBe(saved.id);
    expect(lines[0].grams).toBe(200);
  });

  it('a new generic food comes from USDA', async () => {
    const [l] = await workOut(db, userId, '100 g basmati rice', fake);
    expect(l.ingredient).toMatchObject({ source: 'usda' });
    expect(l.ingredient?.per100g.kcal).toBe(365);
    expect(await rows()).toHaveLength(1);
  });

  it('a packaged food gets an estimate', async () => {
    const [l] = await workOut(db, userId, '40 g sweet chilli sauce', fake);
    expect(l.ingredient?.source).toBe('estimate');
    expect(l.ingredient?.per100g.kcal).toBe(250);
  });

  it('USDA down gives an estimate and logs once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const err of [new UsdaUnavailableError(), new TypeError('weird')]) {
      const usda: UsdaClient = {
        search: async () => {
          throw err;
        },
        get: async () => null,
      };
      const [l] = await workOut(db, userId, '100 g basmati rice', { ai: fake.ai, usda });
      expect(l.ingredient?.source).toBe('estimate');
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0][0])).not.toContain('basmati');
      error.mockClear();
      await db.delete(ingredient);
    }
  });

  it('with no USDA configured it estimates', async () => {
    const [l] = await workOut(db, userId, '100 g basmati rice', { ai: fake.ai, usda: null });
    expect(l.ingredient?.source).toBe('estimate');
  });

  it('AI parse down throws and saves nothing', async () => {
    const ai: MealAi = {
      parse: async () => {
        throw new MealAiUnavailableError();
      },
      readPhoto: async () => ({ kind: 'none' }),
      resolve: async () => [],
      suggest: async () => [],
    };
    await expect(workOut(db, userId, '100 g rice', { ai, usda: fake.usda })).rejects.toBeInstanceOf(
      MealAiUnavailableError,
    );
    expect(await rows()).toHaveLength(0);
  });

  it('AI resolve down throws and saves nothing', async () => {
    const services = stubAi([line({ name: 'a', text: 'a' }), line({ name: 'b', text: 'b' })], async () => {
      throw new MealAiUnavailableError();
    });
    await expect(workOut(db, userId, 'a, b', services)).rejects.toBeInstanceOf(MealAiUnavailableError);
    expect(await rows()).toHaveLength(0);
  });

  it('rejects out-of-range AI numbers', async () => {
    const services = stubAi(
      [
        line({ name: 'zero', grams: 0 }),
        line({ name: 'neg', grams: -5 }),
        line({ name: 'huge', grams: 50_000, kind: 'packaged' }),
      ],
      async (items): Promise<Resolution[]> =>
        items.map((i) => ({ key: i.key, fdcId: null, estimate: { kcal: 2000, proteinG: 1, carbsG: 1, fatG: 1, fibreG: null } })),
    );
    const out = await workOut(db, userId, 'a, b, c', services);
    expect(out.map((l) => l.grams)).toEqual([null, null, null]);
    expect(out.every((l) => l.ingredient === null)).toBe(true);
    expect(await rows()).toHaveLength(0);
  });

  it('a saved food the AI matched loosely is not used', async () => {
    const chicken = await createIngredient(db, userId, { name: 'Chicken', state: 'raw', kind: 'generic', per100g, source: 'label' });
    const services = stubAi([line({ name: 'chicken breast', savedId: chicken.id, search: 'chicken breast' })], (i) => fake.ai.resolve(i));
    const [l] = await workOut(db, userId, '200 g chicken breast', services);
    expect(l.ingredient).toMatchObject({ name: 'chicken breast', source: 'usda' });
    expect(l.ingredient?.id).not.toBe(chicken.id);
  });

  it('a saved food written another way is used, but not cooked for raw', async () => {
    const eggs = await createIngredient(db, userId, { name: 'Eggs', state: 'raw', kind: 'generic', per100g, source: 'label' });
    const [same] = await workOut(db, userId, 'egg', stubAi([line({ name: 'egg', state: 'na', savedId: eggs.id })]));
    expect(same.ingredient?.id).toBe(eggs.id);
    const [cooked] = await workOut(db, userId, 'egg', stubAi([line({ name: 'egg', state: 'cooked', savedId: eggs.id, estimate: per100g })]));
    expect(cooked.ingredient?.id).not.toBe(eggs.id);
  });

  it('ignores an unknown savedId', async () => {
    const other = await addOtherUser(db);
    const theirs = await createIngredient(db, other, {
      name: 'rice',
      state: 'raw',
      kind: 'generic',
      per100g,
      source: 'label',
    });
    const services = stubAi([line({ name: 'basmati rice', savedId: theirs.id, search: 'basmati rice' })], (i) =>
      fake.ai.resolve(i),
    );
    const [l] = await workOut(db, userId, 'rice', services);
    expect(l.ingredient?.id).not.toBe(theirs.id);
    expect(l.ingredient?.source).toBe('usda');
  });

  it('ignores a made-up fdcId and an unknown resolution key', async () => {
    const services = stubAi([line({ name: 'rice', search: 'rice' })], async (items) => [
      { key: 999, fdcId: null, estimate: { kcal: 100, proteinG: 1, carbsG: 1, fatG: 1, fibreG: null } },
      { key: items[0].key, fdcId: 12345, estimate: null },
    ]);
    const [l] = await workOut(db, userId, 'rice', services);
    expect(l.ingredient).toBeNull();
    expect(await rows()).toHaveLength(0);
  });

  it('one ingredient for a repeated new food', async () => {
    const out = await workOut(db, userId, '2 egg, 2 egg', fake);
    expect(out).toHaveLength(2);
    expect(out[0].ingredient?.id).toBe(out[1].ingredient?.id);
    expect(await rows()).toHaveLength(1);
  });

  it('raw and cooked stay apart', async () => {
    const out = await workOut(db, userId, '100 g basmati rice, 150 g cooked rice', fake);
    expect(out[0].ingredient?.id).not.toBe(out[1].ingredient?.id);
    expect(await rows()).toHaveLength(2);
  });

  it('kept entries win with no lookup', async () => {
    const saved = await createIngredient(db, userId, {
      name: 'thing',
      state: 'raw',
      kind: 'generic',
      per100g,
      source: 'label',
    });
    const kept = new Map([['100 g basmati rice', { grams: 75, ingredientId: saved.id }]]);
    const [l] = await workOut(db, userId, '100 g basmati rice', fake, kept);
    expect(l.ingredient?.id).toBe(saved.id);
    expect(l.grams).toBe(75);
    expect(await rows()).toHaveLength(1);
  });

  it('a kept line with no ingredient is worked out again and keeps its grams', async () => {
    const kept = new Map([
      ['basmati rice', { grams: 80, ingredientId: null }],
      ['2 egg', { grams: null, ingredientId: null }],
    ]);
    const [rice, egg] = await workOut(db, userId, 'basmati rice, 2 egg', fake, kept);
    expect(rice.ingredient?.source).toBe('usda');
    expect(rice.grams).toBe(80);
    expect(egg.ingredient?.source).toBe('usda');
    expect(egg.grams).toBe(100);
  });

  it('drops USDA candidates that fail the limits before the AI sees them, and accepts 0 kcal', async () => {
    const lard = { fdcId: 1, description: 'Lard', per100g: { kcal: 960, proteinG: 0, carbsG: 0, fatG: 100, fibreG: null } };
    const salt = { fdcId: 2, description: 'Salt, table', per100g: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: null } };
    let seen: number[] = [];
    const services: MealServices = {
      ai: {
        parse: async () => [line({ name: 'salt', search: 'salt' })],
        readPhoto: async () => ({ kind: 'none' }),
        suggest: async () => [],
        resolve: async (items) => {
          seen = items[0].candidates.map((c) => c.fdcId);
          return [{ key: items[0].key, fdcId: 1, estimate: null }];
        },
      },
      usda: { search: async () => [lard, salt], get: async () => null },
    };
    const [dropped] = await workOut(db, userId, 'salt', services);
    expect(seen).toEqual([2]);
    expect(dropped.ingredient).toBeNull();
    const accept = { ...services, ai: { ...services.ai, resolve: async (i: ResolveItem[]) => [{ key: i[0].key, fdcId: 2, estimate: null }] } };
    const [ok] = await workOut(db, userId, 'salt', accept);
    expect(ok.ingredient).toMatchObject({ source: 'usda', per100g: { kcal: 0 } });
  });

  it('treats a name that normalises to empty as no ingredient', async () => {
    const [l] = await workOut(db, userId, 'x', stubAi([line({ name: ' ., ' })]));
    expect(l.ingredient).toBeNull();
    expect(await rows()).toHaveLength(0);
  });

  it('enforces the limits on text', async () => {
    for (const text of ['   ', 'a'.repeat(2001)]) {
      const err = await workOut(db, userId, text, fake).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(Object.keys(err.fields)).toEqual(['text']);
    }
    const many = stubAi(Array.from({ length: 41 }, (_, i) => line({ name: `f${i}` })));
    const err = await workOut(db, userId, 'lots', many).catch((e) => e);
    expect(err.fields.text).toBe('Keep it to 40 ingredients.');
    const none = stubAi([]);
    const err0 = await workOut(db, userId, 'hm', none).catch((e) => e);
    expect(err0.fields.text).toBe("Couldn't find any ingredients in that.");
  });

  const estimate = { kcal: 240, proteinG: 9, carbsG: 22, fatG: 13, fibreG: null };

  it('a food USDA does not have uses the estimate from the parse, with no second AI call', async () => {
    const resolve = vi.fn(async () => []);
    const services = stubAi([line({ name: 'prawn rissole', state: 'cooked', search: 'prawn rissole', estimate })], resolve);
    const [l] = await workOut(db, userId, 'Prawn Rissole', services);
    expect(l.ingredient).toMatchObject({ source: 'estimate', per100g: estimate });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('uses the parse estimate when resolve gives no usable answer', async () => {
    const answers: ((key: number) => Resolution[])[] = [
      () => [],
      (key) => [{ key, fdcId: null, estimate: null }],
      (key) => [{ key, fdcId: 12345, estimate: null }],
      (key) => [{ key, fdcId: null, estimate: { kcal: 2000, proteinG: 1, carbsG: 1, fatG: 1, fibreG: null } }],
    ];
    for (const answer of answers) {
      const services = stubAi([line({ name: 'rice', search: 'rice', estimate })], async (items) => answer(items[0].key));
      const [l] = await workOut(db, userId, 'rice', services);
      expect(l.ingredient).toMatchObject({ source: 'estimate', per100g: estimate });
      await db.delete(ingredient);
    }
  });

  it('uses the parse estimates when resolve is down, unless a food has none', async () => {
    const down = async () => {
      throw new MealAiUnavailableError();
    };
    const rice = line({ name: 'rice', search: 'rice', estimate });
    const [l] = await workOut(db, userId, 'rice', stubAi([rice], down));
    expect(l.ingredient?.source).toBe('estimate');
    await db.delete(ingredient);

    const egg = line({ name: 'egg', search: 'egg' });
    await expect(workOut(db, userId, 'rice, egg', stubAi([rice, egg], down))).rejects.toBeInstanceOf(MealAiUnavailableError);
    expect(await rows()).toHaveLength(0);
  });

  it('a USDA match still beats the parse estimate', async () => {
    const services = stubAi([line({ name: 'basmati rice', search: 'basmati rice', estimate })], (i) => fake.ai.resolve(i));
    const [l] = await workOut(db, userId, 'rice', services);
    expect(l.ingredient?.source).toBe('usda');
  });

  it('tells the AI what the text is for, and marks a guessed amount', async () => {
    const parse = vi.fn(async () => [line({ name: 'milk', grams: 40, amountGuessed: true }), line({ name: 'egg', grams: 100 })]);
    const services: MealServices = { ai: { parse, resolve: async () => [], readPhoto: async () => ({ kind: 'none' }), suggest: async () => [] }, usda: null };
    const out = await workOut(db, userId, 'milk, 2 egg', services, undefined, 'eaten');
    expect(parse).toHaveBeenLastCalledWith('milk, 2 egg', [], 'eaten');
    expect(out.map((l) => l.amountGuessed)).toEqual([true, false]);
    await workOut(db, userId, 'milk, 2 egg', services);
    expect(parse).toHaveBeenLastCalledWith('milk, 2 egg', [], 'recipe');
  });

  it('an amount that is kept or unusable is not a guess', async () => {
    const services = stubAi([line({ text: 'milk', name: 'milk', grams: 40, amountGuessed: true })]);
    const [kept] = await workOut(db, userId, 'milk', services, new Map([['milk', { grams: 75, ingredientId: null }]]));
    expect(kept).toMatchObject({ grams: 75, amountGuessed: false });
    const bad = stubAi([line({ name: 'milk', grams: 0, amountGuessed: true })]);
    expect((await workOut(db, userId, 'milk', bad))[0]).toMatchObject({ grams: null, amountGuessed: false });
  });
});

describe('workOut na fallback', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(async () => {
    vi.restoreAllMocks();
    await closeTestDbs();
  });

  it('a cooked line does not take a packaged na row', async () => {
    const dry = await createIngredient(db, userId, { name: 'Spaghetti', state: 'na', kind: 'packaged', per100g, source: 'label' });
    const [l] = await workOut(
      db,
      userId,
      'x',
      stubAi([line({ name: 'Spaghetti', state: 'cooked', grams: 200, estimate: per100g, search: 'spaghetti, cooked' })], (i) =>
        fake.ai.resolve(i),
      ),
    );
    expect(l.ingredient?.id).not.toBe(dry.id);
  });

  it('a raw line does not take a generic na row', async () => {
    const oil = await createIngredient(db, userId, { name: 'Olive oil', state: 'na', kind: 'generic', per100g, source: 'label' });
    const [l] = await workOut(
      db,
      userId,
      'x',
      stubAi([line({ name: 'Olive oil', state: 'raw', grams: 10, estimate: per100g, search: 'olive oil' })], (i) =>
        fake.ai.resolve(i),
      ),
    );
    expect(l.ingredient?.id).not.toBe(oil.id);
  });

  describe('fibre', () => {
    const hit = (fibreG: number | null) => ({ fdcId: 1, description: 'Chicken, raw', per100g: { ...per100g, fibreG } });
    const work = async (usdaFibre: number | null, aiFibre: number | null | undefined) => {
      const estimate = aiFibre === undefined ? null : { ...per100g, fibreG: aiFibre };
      const s = stubAi([line({ name: 'chicken', search: 'chicken', estimate })], async (i) => [
        { key: i[0].key, fdcId: 1, estimate: null },
      ]);
      const usda: UsdaClient = { search: async () => [hit(usdaFibre)], get: async () => null };
      const [l] = await workOut(db, userId, 'chicken', { ...s, usda });
      return l.ingredient;
    };
    it.each([
      [2.6, 0, 2.6],
      [null, 0, 0],
      [null, 3, null],
      [null, null, null],
      [null, undefined, null],
    ])('USDA %s with the AI saying %s is %s', async (usda, ai, want) => {
      expect(await work(usda, ai)).toMatchObject({ source: 'usda', per100g: { fibreG: want } });
    });
    it('keeps an estimate whose fibre is empty or out of range, without the fibre', async () => {
      for (const fibreG of [null, 140]) {
        const s = stubAi([line({ name: `food ${fibreG}`, estimate: { ...per100g, fibreG } })]);
        const [l] = await workOut(db, userId, 'x', { ...s, usda: null });
        expect(l.ingredient).toMatchObject({ source: 'estimate', per100g: { kcal: 100, fibreG: null } });
      }
    });
    it('keeps the fibre of an estimate', async () => {
      const s = stubAi([line({ name: 'bean stew', estimate: { ...per100g, fibreG: 6 } })]);
      const [l] = await workOut(db, userId, 'x', { ...s, usda: null });
      expect(l.ingredient).toMatchObject({ source: 'estimate', per100g: { fibreG: 6 } });
    });
  });
});
