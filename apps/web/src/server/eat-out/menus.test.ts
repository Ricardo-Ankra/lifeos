import { afterEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { restaurant, restaurantDish } from '@/db/schema';
import type { DishView } from '@/domain/eating-out';
import { closeTestDbs } from '@/db/test-db';
import { NotFoundError, ValidationError } from '../errors';
import { addOtherUser, setup } from '../test-helpers';
import {
  acceptMenu,
  askTwice,
  checkRestaurantName,
  findRestaurant,
  loadRestaurant,
  lookupMenu,
  recentRestaurants,
  refreshMenu,
  touchRestaurant,
  type LookupResult,
  type MenuDraft,
} from './menus';
import {
  MalformedAnswerError,
  RestaurantAiBusyError,
  RestaurantAiUnavailableError,
  type RawDish,
  type RestaurantAi,
} from './restaurant-ai';
import { createFakeRestaurantAi } from './restaurant-ai-fake';
import { OfficialMenuError, type OfficialMenu, type OfficialMenuReader } from './official-menus';

afterEach(closeTestDbs);

const NOW = new Date('2026-12-16T10:00:00Z');
const LATER = new Date('2026-12-20T10:00:00Z');
const signal = () => new AbortController().signal;

function readyId(result: LookupResult): string {
  if (result.status !== 'ready') throw new Error(`expected ready, got ${result.status}`);
  return result.restaurantId;
}

function draftOf(result: LookupResult): MenuDraft {
  if (result.status !== 'confirm') throw new Error(`expected confirm, got ${result.status}`);
  return result.draft;
}

async function rowCounts(db: Db): Promise<{ restaurants: number; dishes: number }> {
  const restaurants = await db.select().from(restaurant);
  const dishes = await db.select().from(restaurantDish);
  return { restaurants: restaurants.length, dishes: dishes.length };
}

describe('checkRestaurantName', () => {
  it('trims the name', () => {
    expect(checkRestaurantName('  Steers ')).toBe('Steers');
  });

  it("rejects '', 'a', '!!', 81 characters and anything not text", () => {
    for (const bad of ['', 'a', '!!', 'x'.repeat(81), '   ', null, 42]) {
      expect(() => checkRestaurantName(bad)).toThrow(ValidationError);
    }
    expect(() => checkRestaurantName('a')).toThrow(
      expect.objectContaining({ fields: { restaurant: 'Enter a restaurant name.' } }),
    );
    expect(checkRestaurantName('x'.repeat(80))).toHaveLength(80);
  });
});

describe('askTwice', () => {
  it('asks once more after a malformed answer', async () => {
    let n = 0;
    const answer = await askTwice(async () => {
      n += 1;
      if (n === 1) throw new MalformedAnswerError();
      return 'ok';
    });
    expect(answer).toBe('ok');
    expect(n).toBe(2);
  });

  it('gives up after two malformed answers', async () => {
    let n = 0;
    const ask = async () => {
      n += 1;
      throw new MalformedAnswerError();
    };
    await expect(askTwice(ask)).rejects.toBeInstanceOf(RestaurantAiUnavailableError);
    expect(n).toBe(2);
  });

  it('does not ask again after other errors', async () => {
    let n = 0;
    const ask = async () => {
      n += 1;
      throw new RestaurantAiBusyError();
    };
    await expect(askTwice(ask)).rejects.toBeInstanceOf(RestaurantAiBusyError);
    expect(n).toBe(1);
  });
});

describe('lookupMenu', () => {
  it('first visit saves the menu', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const id = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);

    const view = await loadRestaurant(db, userId, id);
    expect(view.id).toBe(id);
    expect(view.name).toBe('Steers');
    expect(view.menuDay).toBe('2026-12-16');
    expect(view.dishes).toHaveLength(7);

    const burger = view.dishes.find((d) => d.name === 'Burger & Chips');
    expect(burger).toMatchObject({ basis: 'estimate', rejectedKcal: 299 });
    expect(burger?.figure.kcal).toBe(900);

    const chicken = view.dishes.find((d) => d.name === 'Flame-grilled chicken');
    expect(chicken).toMatchObject({
      basis: 'menu',
      comesWith: 'side salad',
      type: 'main',
      rejectedKcal: null,
      sourceUrl: 'https://www.menucalories.co.za/steers',
      hidden: false,
      addedByOwner: false,
    });
    // The menu gives no fibre, so it is the estimate's 3 g scaled from 560 kcal.
    expect(chicken?.figure).toEqual({ kcal: 520, proteinG: 48, carbsG: 20, fatG: 27, fibreG: expect.closeTo((3 * 520) / 560) });

    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row).toMatchObject({ normName: 'steers', typedName: 'steers' });
    expect(row.menuReadAt?.toISOString()).toBe(NOW.toISOString());
    expect(row.lastUsedAt.toISOString()).toBe(NOW.toISOString());
  });

  it('kJ figures are converted', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    const view = await loadRestaurant(db, userId, id);
    const salad = view.dishes.find((d) => d.name === 'Grilled chicken salad');
    expect(salad?.basis).toBe('menu');
    expect(salad?.figure.kcal).toBeCloseTo(358.5, 1);
  });

  it('a repeat visit asks the AI nothing', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const id = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    ai.calls.length = 0;
    const again = await lookupMenu(db, userId, ai, '  STEERS ', signal(), LATER);
    expect(readyId(again)).toBe(id);
    expect(ai.calls).toEqual([]);
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row.lastUsedAt.toISOString()).toBe(LATER.toISOString());
    expect(row.menuReadAt?.toISOString()).toBe(NOW.toISOString());
  });

  it('a saved restaurant with no menu opens without asking the AI', async () => {
    const { db, userId } = await setup();
    const [row] = await db
      .insert(restaurant)
      .values({ userId, name: 'Nando’s', normName: 'nandos', menuReadAt: null })
      .returning();
    const ai = createFakeRestaurantAi();
    expect(readyId(await lookupMenu(db, userId, ai, "nando's", signal(), NOW))).toBe(row.id);
    expect(ai.calls).toEqual([]);
    const view = await loadRestaurant(db, userId, row.id);
    expect(view.menuDay).toBeNull();
    expect(view.dishes).toEqual([]);
  });

  it('the words typed last time open the saved menu', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const id = readyId(await lookupMenu(db, userId, ai, 'steers rosebank', signal(), NOW));
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);
    ai.calls.length = 0;
    expect(readyId(await lookupMenu(db, userId, ai, 'Steers Rosebank', signal(), NOW))).toBe(id);
    expect(ai.calls).toEqual([]);

    const draft = draftOf(await lookupMenu(db, userId, ai, 'stears', signal(), NOW));
    expect(draft.foundName).toBe('Steers');
    expect(readyId(await acceptMenu(db, userId, ai, draft, null, signal(), NOW))).toBe(id);
    ai.calls.length = 0;
    expect(readyId(await lookupMenu(db, userId, ai, 'stears', signal(), NOW))).toBe(id);
    expect(ai.calls).toEqual([]);
    expect((await rowCounts(db)).restaurants).toBe(1);
  });

  it('a saved chain typed with another area opens the saved menu without asking the AI', async () => {
    const { db, userId } = await setup();
    const [hussar] = await db
      .insert(restaurant)
      .values({ userId, name: 'The Hussar Grill', normName: 'hussar grill', typedName: 'hussar grill camps bay', lastUsedAt: NOW })
      .returning();
    const ai = createFakeRestaurantAi();
    const steersId = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    ai.calls.length = 0;

    expect(readyId(await lookupMenu(db, userId, ai, 'hussar grill rosebank', signal(), LATER))).toBe(hussar.id);
    expect(readyId(await lookupMenu(db, userId, ai, 'steers rosebank', signal(), LATER))).toBe(steersId);
    expect(ai.calls).toEqual([]);
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, hussar.id));
    expect(row.typedName).toBe('hussar grill camps bay');
    expect(row.lastUsedAt.toISOString()).toBe(LATER.toISOString());
    expect((await rowCounts(db)).restaurants).toBe(2);
  });

  it('a saved name inside another one does not open for it', async () => {
    const { db, userId } = await setup();
    await db.insert(restaurant).values({ userId, name: 'The Grill', normName: 'grill', menuReadAt: null });
    const ai = createFakeRestaurantAi();
    const draft = draftOf(await lookupMenu(db, userId, ai, 'hussar grill', signal(), NOW));
    expect(draft.foundName).toBe('Moonlight Grill');
    expect(ai.calls).toEqual(['search', 'readMenu']);
  });

  it('a different restaurant is asked about and nothing is saved', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const result = await lookupMenu(db, userId, ai, 'Zanzibar Grill Pofadder', signal(), NOW);
    const draft = draftOf(result);
    expect(draft.foundName).toBe('Moonlight Grill');
    expect(draft.typed).toBe('Zanzibar Grill Pofadder');
    expect(draft.dishes).toEqual([
      {
        name: 'Grilled hake',
        comesWith: null,
        type: 'main',
        listed: null,
        sourceUrl: 'https://www.example.com/moonlight-grill',
      },
    ]);
    expect(ai.calls).toEqual(['search', 'readMenu']);
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });

  it('an area the results mention opens ready and saves', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const id = readyId(await lookupMenu(db, userId, ai, 'steers rosebank', signal(), NOW));
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);
    expect((await loadRestaurant(db, userId, id)).name).toBe('Steers');
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row).toMatchObject({ normName: 'steers', typedName: 'steers rosebank' });
  });

  it('an area the results do not mention is asked about and nothing is saved', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const draft = draftOf(await lookupMenu(db, userId, ai, 'steers pofadder', signal(), NOW));
    expect(draft.foundName).toBe('Steers');
    expect(draft.typed).toBe('steers pofadder');
    expect(draft.dishes).toHaveLength(7);
    expect(ai.calls).toEqual(['search', 'readMenu']);
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });

    const accepting = createFakeRestaurantAi();
    const id = readyId(await acceptMenu(db, userId, accepting, draft, null, signal(), NOW));
    expect(accepting.calls).toEqual(['estimate']);
    expect((await loadRestaurant(db, userId, id)).name).toBe('Steers');
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row).toMatchObject({ normName: 'steers', typedName: 'steers pofadder' });
    expect(await rowCounts(db)).toEqual({ restaurants: 1, dishes: 7 });
  });

  it('a malformed answer is asked again once', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    let fails = 1;
    const ai: RestaurantAi = {
      ...fake,
      async readMenu(restaurantName, results, s) {
        if (fails > 0) {
          fails -= 1;
          throw new MalformedAnswerError();
        }
        return fake.readMenu(restaurantName, results, s);
      },
    };
    const id = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    expect(fake.calls).toEqual(['search', 'readMenu', 'estimate']);
    expect((await loadRestaurant(db, userId, id)).dishes).toHaveLength(7);
  });

  it('two malformed answers save nothing', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    let asked = 0;
    const ai: RestaurantAi = {
      ...fake,
      async readMenu() {
        asked += 1;
        throw new MalformedAnswerError();
      },
    };
    await expect(lookupMenu(db, userId, ai, 'steers', signal(), NOW)).rejects.toBeInstanceOf(
      RestaurantAiUnavailableError,
    );
    expect(asked).toBe(2);
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });

  it('a malformed estimate is asked again, and only the estimate', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    let fails = 1;
    const ai: RestaurantAi = {
      ...fake,
      async estimate(restaurantName, dishes, s) {
        if (fails > 0) {
          fails -= 1;
          fake.calls.push('estimate');
          return [];
        }
        return fake.estimate(restaurantName, dishes, s);
      },
    };
    const id = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    expect(fake.calls).toEqual(['search', 'readMenu', 'estimate', 'estimate']);
    expect((await loadRestaurant(db, userId, id)).dishes).toHaveLength(7);
  });

  it('estimates that are missing or out of range drop their dish', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const ai: RestaurantAi = {
      ...fake,
      async estimate(restaurantName, dishes, s) {
        const entries = await fake.estimate(restaurantName, dishes, s);
        return entries.flatMap((e) => {
          const name = dishes.find((d) => d.key === e.key)?.name;
          if (name === 'Milkshake') return [];
          if (name === 'Chips') return [{ ...e, kcal: 4001 }];
          if (name === 'Ribs 400 g') return [{ ...e, fatG: null }];
          if (name === 'King burger') return [{ ...e, proteinG: 1001 }];
          return [e];
        });
      },
    };
    const id = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    const names = (await loadRestaurant(db, userId, id)).dishes.map((d) => d.name).sort();
    expect(names).toEqual(['Burger & Chips', 'Flame-grilled chicken', 'Grilled chicken salad']);
  });

  it('one bad dish is dropped', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const bad = (over: Partial<RawDish>): RawDish => ({
      name: 'Bad dish',
      comesWith: null,
      type: 'main',
      energy: null,
      energyUnit: null,
      proteinG: null,
      carbsG: null,
      fatG: null,
      fibreG: null,
      source: 0,
      ...over,
    });
    const ai: RestaurantAi = {
      ...fake,
      async readMenu(restaurantName, results, s) {
        const read = await fake.readMenu(restaurantName, results, s);
        return { ...read, dishes: [bad({ name: null }), ...read.dishes, bad({ name: 'Soup of the day', type: 'soup' })] };
      },
    };
    const id = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    expect((await loadRestaurant(db, userId, id)).dishes).toHaveLength(7);
  });

  it('reading drops long, repeated and extra dishes and cleans their figures', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const dish = (name: string, over: Partial<RawDish> = {}): RawDish => ({
      name,
      comesWith: null,
      type: 'main',
      energy: null,
      energyUnit: null,
      proteinG: null,
      carbsG: null,
      fatG: null,
      fibreG: null,
      source: 0,
      ...over,
    });
    const ai: RestaurantAi = {
      ...fake,
      async readMenu() {
        return {
          restaurant: 'Moonlight Grill',
          dishes: [
            dish('x'.repeat(121)),
            dish('  Grilled hake ', {
              comesWith: 'y'.repeat(201),
              type: 'Main',
              energy: 600,
              energyUnit: null,
              proteinG: 1001,
              source: 7,
            }),
            dish('grilled  HAKE'),
            dish('Hake and chips', { energy: 0, energyUnit: 'kcal', comesWith: '  ' }),
            dish('Calamari', { energy: 700, energyUnit: 'kcal', proteinG: 1001, carbsG: -1, fatG: 30, source: 0 }),
            ...Array.from({ length: 15 }, (_, i) => dish(`Extra ${i}`)),
          ],
        };
      },
    };
    const draft = draftOf(await lookupMenu(db, userId, ai, 'Zanzibar Grill', signal(), NOW));
    expect(draft.dishes).toHaveLength(15);
    expect(draft.dishes[0]).toEqual({
      name: 'Grilled hake',
      comesWith: null,
      type: 'main',
      listed: null,
      sourceUrl: null,
    });
    expect(draft.dishes[1]).toMatchObject({ name: 'Hake and chips', comesWith: null, listed: null });
    expect(draft.dishes[2]).toMatchObject({
      name: 'Calamari',
      listed: { kcal: 700, proteinG: null, carbsG: null, fatG: 30, fibreG: null },
      sourceUrl: 'https://www.example.com/moonlight-grill',
    });
    expect(draft.dishes.at(-1)?.name).toBe('Extra 11');
  });

  // The Steers page labels every burger "Burger & Chips", though half its figures are for the burger alone.
  it('a "comes with" shared by three or more dishes with menu figures is dropped as a section label', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const dish = (name: string, comesWith: string | null, energy: number | null): RawDish => ({
      name,
      comesWith,
      type: 'main',
      energy,
      energyUnit: energy === null ? null : 'kcal',
      proteinG: null,
      carbsG: null,
      fatG: null,
      fibreG: null,
      source: 0,
    });
    const asked: { name: string; comesWith: string | null }[] = [];
    const ai: RestaurantAi = {
      ...fake,
      async readMenu() {
        return {
          restaurant: 'Moonlight Grill',
          dishes: [
            dish('Cheese', 'Burger & Chips', 348),
            dish('King', ' burger  & chips ', 461),
            dish('Rave', 'Burger & Chips', 292),
            dish('Veggie', 'Burger & Chips', null),
            dish('Chicken', 'Chicken & Chips', 2478),
            dish('Feast', 'Chicken & Chips', 2918),
            dish('Hake', 'side salad', 520),
          ],
        };
      },
      async estimate(_restaurant, dishes) {
        asked.push(...dishes.map((d) => ({ name: d.name, comesWith: d.comesWith })));
        return dishes.map((d) => ({ key: d.key, kcal: 500, proteinG: 20, carbsG: 50, fatG: 20, fibreG: null }));
      },
    };
    const draft = draftOf(await lookupMenu(db, userId, ai, 'Zanzibar Grill', signal(), NOW));
    const comesWith = Object.fromEntries(draft.dishes.map((d) => [d.name, d.comesWith]));
    expect(comesWith).toEqual({
      Cheese: null,
      King: null,
      Rave: null,
      Veggie: 'Burger & Chips',
      Chicken: 'Chicken & Chips',
      Feast: 'Chicken & Chips',
      Hake: 'side salad',
    });
    await acceptMenu(db, userId, ai, draft, null, signal(), NOW);
    expect(asked.find((d) => d.name === 'Cheese')?.comesWith).toBeNull();
    expect(asked.find((d) => d.name === 'Veggie')?.comesWith).toBe('Burger & Chips');
  });

  it('an unsafe source address is not kept', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const ai: RestaurantAi = {
      ...fake,
      async search() {
        fake.calls.push('search');
        return [{ url: 'javascript:alert(1)', title: 'x', text: 'x' }];
      },
    };
    const draft = draftOf(await lookupMenu(db, userId, ai, 'Zanzibar Grill', signal(), NOW));
    expect(draft.dishes[0].sourceUrl).toBeNull();
  });

  // A live Burger King search put a menu price page first, and its rounded figures were saved.
  it('reads the results ranked, and a figure from a price list is not taken as published', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const prices = {
      url: 'https://menupricesza.org/moonlight-grill-menu/',
      title: 'Moonlight Grill Menu Prices',
      text: 'Grilled hake 900 kcal R120',
    };
    const nutrition = { url: 'https://glyco.co.za/eat-out/moonlight', title: 'Moonlight Grill', text: 'Calamari 610 kcal' };
    let readFrom: string[] = [];
    const dish = (name: string, energy: number, source: number): RawDish => ({
      name,
      comesWith: null,
      type: 'main',
      energy,
      energyUnit: 'kcal',
      proteinG: null,
      carbsG: null,
      fatG: null,
      fibreG: null,
      source,
    });
    const ai: RestaurantAi = {
      ...fake,
      async search() {
        return [prices, nutrition];
      },
      async readMenu(_restaurant, results) {
        readFrom = results.map((r) => r.url);
        return { restaurant: 'Moonlight Grill', dishes: [dish('Calamari', 610, 0), dish('Grilled hake', 900, 1)] };
      },
    };
    const draft = draftOf(await lookupMenu(db, userId, ai, 'Zanzibar Grill', signal(), NOW));
    expect(readFrom).toEqual([nutrition.url, prices.url]);
    expect(draft.dishes[0]).toMatchObject({ name: 'Calamari', listed: { kcal: 610 }, sourceUrl: nutrition.url });
    expect(draft.dishes[1]).toMatchObject({ name: 'Grilled hake', listed: null, sourceUrl: prices.url });
  });

  it('no menu saves nothing', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    expect(await lookupMenu(db, userId, ai, ' Nomenu Diner ', signal(), NOW)).toEqual({
      status: 'none',
      name: 'Nomenu Diner',
    });
    expect(ai.calls).toEqual(['search']);
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });

  it('a menu with no name or no dishes saves nothing', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const noName: RestaurantAi = {
      ...fake,
      async readMenu(r, results, s) {
        return { ...(await fake.readMenu(r, results, s)), restaurant: '  ' };
      },
    };
    const noDishes: RestaurantAi = {
      ...fake,
      async readMenu(r, results, s) {
        return { ...(await fake.readMenu(r, results, s)), dishes: [] };
      },
    };
    expect((await lookupMenu(db, userId, noName, 'steers', signal(), NOW)).status).toBe('none');
    expect((await lookupMenu(db, userId, noDishes, 'steers', signal(), NOW)).status).toBe('none');
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });

  it('a busy AI is passed on and saves nothing', async () => {
    const { db, userId } = await setup();
    await expect(
      lookupMenu(db, userId, createFakeRestaurantAi(), 'busy place', signal(), NOW),
    ).rejects.toBeInstanceOf(RestaurantAiBusyError);
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });

  it('rejects a bad name before asking the AI', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    await expect(lookupMenu(db, userId, ai, '!!', signal(), NOW)).rejects.toBeInstanceOf(ValidationError);
    expect(ai.calls).toEqual([]);
  });

  it('two lookups at once save one restaurant', async () => {
    const { db, userId } = await setup();
    const results = await Promise.all([
      lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW),
      lookupMenu(db, userId, createFakeRestaurantAi(), 'Steers', signal(), NOW),
    ]);
    expect(readyId(results[0])).toBe(readyId(results[1]));
    expect(await rowCounts(db)).toEqual({ restaurants: 1, dishes: 7 });
  });
});

describe('acceptMenu', () => {
  async function moonlightDraft(db: Db, userId: string): Promise<MenuDraft> {
    return draftOf(await lookupMenu(db, userId, createFakeRestaurantAi(), 'Zanzibar Grill Pofadder', signal(), NOW));
  }

  it('accepting saves under the found name', async () => {
    const { db, userId } = await setup();
    const draft = await moonlightDraft(db, userId);
    const ai = createFakeRestaurantAi();
    const id = readyId(await acceptMenu(db, userId, ai, draft, null, signal(), NOW));
    expect(ai.calls).toEqual(['estimate']);

    const view = await loadRestaurant(db, userId, id);
    expect(view.name).toBe('Moonlight Grill');
    expect(view.menuDay).toBe('2026-12-16');
    expect(view.dishes).toHaveLength(1);
    expect(view.dishes[0]).toMatchObject({ name: 'Grilled hake', basis: 'estimate', rejectedKcal: null });
    expect(view.dishes[0].figure).toEqual({ kcal: 600, proteinG: 45, carbsG: 40, fatG: 28, fibreG: 4 });

    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row).toMatchObject({ normName: 'moonlight grill', typedName: 'zanzibar grill pofadder' });

    const again = createFakeRestaurantAi();
    expect(readyId(await lookupMenu(db, userId, again, 'zanzibar grill pofadder', signal(), NOW))).toBe(id);
    expect(again.calls).toEqual([]);
  });

  it('saves the menu\u2019s fibre, and takes a draft from an old page without it', async () => {
    const { db, userId } = await setup();
    const draft = await moonlightDraft(db, userId);
    const listed = { kcal: 600, proteinG: 45, carbsG: 40, fatG: 28 };
    const saved = async (figures: object) => {
      const sent = { ...draft, dishes: [{ ...draft.dishes[0], listed: figures }] };
      // This estimate knows no fibre, so what is saved is the menu's own figure.
      const fake = createFakeRestaurantAi();
      const ai: RestaurantAi = {
        ...fake,
        estimate: async (_r, dishes) => dishes.map((d) => ({ key: d.key, ...listed, fibreG: null })),
      };
      const id = readyId(await acceptMenu(db, userId, ai, sent, null, signal(), NOW));
      return (await loadRestaurant(db, userId, id)).dishes[0];
    };
    expect(await saved({ ...listed, fibreG: 6 })).toMatchObject({ basis: 'menu', figure: { fibreG: 6 } });
    expect(await saved(listed)).toMatchObject({ basis: 'menu', figure: { fibreG: null } });
  });

  it('a tampered draft is refused', async () => {
    const { db, userId } = await setup();
    const draft = await moonlightDraft(db, userId);
    const dish = draft.dishes[0];
    const tampered: unknown[] = [
      { ...draft, dishes: Array.from({ length: 16 }, (_, i) => ({ ...dish, name: `Dish ${i}` })) },
      { ...draft, dishes: [{ ...dish, name: 'x'.repeat(121) }] },
      { ...draft, dishes: [{ ...dish, sourceUrl: 'javascript:alert(1)' }] },
      { ...draft, dishes: [{ ...dish, sourceUrl: `https://example.com/${'a'.repeat(2029)}` }] },
      { ...draft, dishes: [{ ...dish, name: '.' }] },
      { ...draft, dishes: [] },
      { ...draft, dishes: [{ ...dish, type: 'soup' }] },
      { ...draft, dishes: [{ ...dish, comesWith: 'y'.repeat(201) }] },
      { ...draft, dishes: [{ ...dish, listed: { kcal: 500, proteinG: 1001, carbsG: null, fatG: null, fibreG: null } }] },
      { ...draft, dishes: [{ ...dish, listed: { kcal: 0, proteinG: null, carbsG: null, fatG: null, fibreG: null } }] },
      { ...draft, dishes: [dish, { ...dish, name: ' grilled HAKE ' }] },
      { ...draft, typed: '!!' },
      { ...draft, foundName: 'x'.repeat(81) },
      null,
      'draft',
    ];
    for (const bad of tampered) {
      const ai = createFakeRestaurantAi();
      await expect(acceptMenu(db, userId, ai, bad, null, signal(), NOW)).rejects.toBeInstanceOf(ValidationError);
      expect(ai.calls).toEqual([]);
    }
    expect(await rowCounts(db)).toEqual({ restaurants: 0, dishes: 0 });
  });

  it('with a restaurant it replaces that menu and keeps its name', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    const draft = await moonlightDraft(db, userId);
    const ai = createFakeRestaurantAi();
    expect(readyId(await acceptMenu(db, userId, ai, draft, id, signal(), LATER))).toBe(id);
    expect(ai.calls).toEqual(['estimate']);
    const view = await loadRestaurant(db, userId, id);
    expect(view.name).toBe('Steers');
    expect(view.menuDay).toBe('2026-12-20');
    expect(view.dishes.map((d) => d.name)).toEqual(['Grilled hake']);
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row).toMatchObject({ normName: 'steers', typedName: 'steers' });
    expect(await rowCounts(db)).toEqual({ restaurants: 1, dishes: 1 });
  });
});

describe('refreshMenu', () => {
  it('refresh keeps what the owner changed', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    const byName = (name: string) => and(eq(restaurantDish.restaurantId, id), eq(restaurantDish.name, name));
    await db
      .update(restaurantDish)
      .set({ basis: 'owner', kcal: 700, rejectedKcal: null })
      .where(byName('Flame-grilled chicken'));
    await db.update(restaurantDish).set({ hidden: true }).where(byName('Milkshake'));
    const extra = {
      restaurantId: id,
      comesWith: null,
      type: 'main' as const,
      kcal: 500,
      proteinG: 20,
      carbsG: 40,
      fatG: 25,
      basis: 'estimate' as const,
    };
    await db.insert(restaurantDish).values([
      { ...extra, name: 'Boerewors roll', normName: 'boerewors roll', addedByOwner: true },
      { ...extra, name: 'Old special', normName: 'old special' },
    ]);
    const kept = ['Flame-grilled chicken', 'Milkshake', 'Boerewors roll'];
    const keptViews = (dishes: DishView[]) => kept.map((name) => dishes.find((d) => d.name === name));
    const before = keptViews((await loadRestaurant(db, userId, id)).dishes);
    expect(before).toEqual([
      expect.objectContaining({ basis: 'owner', figure: expect.objectContaining({ kcal: 700 }) }),
      expect.objectContaining({ hidden: true }),
      expect.objectContaining({ addedByOwner: true }),
    ]);

    const ai = createFakeRestaurantAi();
    expect(readyId(await refreshMenu(db, userId, ai, id, signal(), LATER))).toBe(id);
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);

    const view = await loadRestaurant(db, userId, id);
    expect(view.menuDay).toBe('2026-12-20');
    expect(keptViews(view.dishes)).toEqual(before);
    const names = view.dishes.map((d) => d.name);
    expect(names).not.toContain('Old special');
    expect(view.dishes).toHaveLength(8);
  });

  it('leaves a corrected dish\u2019s fibre alone', async () => {
    const { db, userId } = await setup();
    const fake = createFakeRestaurantAi();
    const ai: RestaurantAi = {
      ...fake,
      async readMenu(r, results, s) {
        const menu = await fake.readMenu(r, results, s);
        return { ...menu, dishes: menu.dishes.map((d) => ({ ...d, fibreG: 6 })) };
      },
    };
    const id = readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW));
    const fibreOf = async (name: string) =>
      (await loadRestaurant(db, userId, id)).dishes.find((d) => d.name === name)?.figure.fibreG;
    expect(await fibreOf('Flame-grilled chicken')).toBe(6);
    await db
      .update(restaurantDish)
      .set({ basis: 'owner', fibreG: 4 })
      .where(and(eq(restaurantDish.restaurantId, id), eq(restaurantDish.name, 'Flame-grilled chicken')));
    readyId(await refreshMenu(db, userId, ai, id, signal(), LATER));
    expect(await fibreOf('Flame-grilled chicken')).toBe(4);
    expect(await fibreOf('Grilled chicken salad')).toBe(6);
  });

  it('searches for what was typed when it holds the name, otherwise the name', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers rosebank', signal(), NOW));
    const fake = createFakeRestaurantAi();
    const searched: string[] = [];
    const ai: RestaurantAi = {
      ...fake,
      async search(r, s) {
        searched.push(r);
        return fake.search(r, s);
      },
    };
    await refreshMenu(db, userId, ai, id, signal(), LATER);
    await db.update(restaurant).set({ typedName: 'stears' }).where(eq(restaurant.id, id));
    await refreshMenu(db, userId, ai, id, signal(), LATER);
    expect(searched).toEqual(['steers rosebank', 'Steers']);
  });

  it('a different restaurant on refresh is asked about and changes nothing', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    const fake = createFakeRestaurantAi();
    const ai: RestaurantAi = {
      ...fake,
      async readMenu(r, results, s) {
        return { ...(await fake.readMenu(r, results, s)), restaurant: 'Steers Express' };
      },
    };
    const draft = draftOf(await refreshMenu(db, userId, ai, id, signal(), LATER));
    expect(draft.foundName).toBe('Steers Express');
    expect(fake.calls).toEqual(['search', 'readMenu']);
    expect((await loadRestaurant(db, userId, id)).menuDay).toBe('2026-12-16');
  });

  it('an area typed last time that the results do not mention is asked about and changes nothing', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    await db.update(restaurant).set({ typedName: 'steers pofadder' }).where(eq(restaurant.id, id));
    const before = await loadRestaurant(db, userId, id);
    const ai = createFakeRestaurantAi();
    const draft = draftOf(await refreshMenu(db, userId, ai, id, signal(), LATER));
    expect(draft.foundName).toBe('Steers');
    expect(draft.typed).toBe('steers pofadder');
    expect(ai.calls).toEqual(['search', 'readMenu']);
    expect(await loadRestaurant(db, userId, id)).toEqual(before);
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row.menuReadAt?.toISOString()).toBe(NOW.toISOString());
  });

  it('an area typed last time that the results mention refreshes', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers sea point', signal(), NOW));
    const ai = createFakeRestaurantAi();
    expect(readyId(await refreshMenu(db, userId, ai, id, signal(), LATER))).toBe(id);
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);
    expect((await loadRestaurant(db, userId, id)).menuDay).toBe('2026-12-20');
  });

  it('a failed refresh keeps the old menu', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    const before = await loadRestaurant(db, userId, id);

    const fake = createFakeRestaurantAi();
    const busy: RestaurantAi = {
      ...fake,
      async search() {
        throw new RestaurantAiBusyError();
      },
    };
    const empty: RestaurantAi = { ...fake, search: async () => [] };
    const malformed: RestaurantAi = {
      ...fake,
      async readMenu() {
        throw new MalformedAnswerError();
      },
    };
    await expect(refreshMenu(db, userId, busy, id, signal(), LATER)).rejects.toBeInstanceOf(RestaurantAiBusyError);
    expect(await refreshMenu(db, userId, empty, id, signal(), LATER)).toEqual({ status: 'none', name: 'Steers' });
    await expect(refreshMenu(db, userId, malformed, id, signal(), LATER)).rejects.toBeInstanceOf(
      RestaurantAiUnavailableError,
    );

    expect(await loadRestaurant(db, userId, id)).toEqual(before);
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row.menuReadAt?.toISOString()).toBe(NOW.toISOString());
  });
});

describe('official menus', () => {
  const OFFICIAL: OfficialMenu = {
    restaurant: 'Burger King',
    sourceUrl: 'https://www.burgerking.co.za/nutrition-explorer',
    dishes: [
      { name: 'WHOPPER', type: 'main', figure: { kcal: 566.92, proteinG: 33.4, carbsG: 50.9, fatG: 25.2, fibreG: null } },
      { name: 'Medium Fries', type: 'side', figure: { kcal: 167.03, proteinG: 2, carbsG: 22, fatG: 8, fibreG: null } },
      ...Array.from({ length: 20 }, (_, i) => ({
        name: `Burger ${i}`,
        type: 'main' as const,
        figure: { kcal: 400 + i, proteinG: 20, carbsG: 40, fatG: 15, fibreG: null },
      })),
    ],
  };
  const officialFor = (menu: OfficialMenu | null) => {
    const asked: string[] = [];
    const reader: OfficialMenuReader = async (typed) => {
      asked.push(typed);
      return menu;
    };
    return { asked, reader };
  };

  it("saves the fibre a chain's own menu gives, and none as not known", async () => {
    const { db, userId } = await setup();
    const [whopper, fries] = OFFICIAL.dishes;
    const menu = { ...OFFICIAL, dishes: [{ ...whopper, figure: { ...whopper.figure, fibreG: 3.1 } }, fries] };
    const id = readyId(
      await lookupMenu(db, userId, createFakeRestaurantAi(), 'burger king', signal(), NOW, officialFor(menu).reader),
    );
    const view = await loadRestaurant(db, userId, id);
    expect(new Map(view.dishes.map((d) => [d.name, d.figure.fibreG]))).toEqual(
      new Map([['WHOPPER', 3.1], ['Medium Fries', null]]),
    );
  });

  it("a chain's own menu is saved whole, as published, without asking the AI", async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const { asked, reader } = officialFor(OFFICIAL);
    const id = readyId(await lookupMenu(db, userId, ai, 'burger king rosebank', signal(), NOW, reader));
    expect(asked).toEqual(['burger king rosebank']);
    expect(ai.calls).toEqual([]);
    const view = await loadRestaurant(db, userId, id);
    expect(view.name).toBe('Burger King');
    expect(view.dishes).toHaveLength(22);
    expect(view.dishes.find((d) => d.name === 'WHOPPER')).toMatchObject({
      type: 'main',
      figure: { kcal: 566.92, proteinG: 33.4, carbsG: 50.9, fatG: 25.2, fibreG: null },
      basis: 'menu',
      rejectedKcal: null,
      sourceUrl: OFFICIAL.sourceUrl,
    });
    expect(await findRestaurant(db, userId, 'burger king rosebank')).toBe(id);
  });

  it('a restaurant with no reader is searched for', async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW, officialFor(null).reader));
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);
  });

  it("a chain's menu that cannot be read is searched for instead", async () => {
    const { db, userId } = await setup();
    const ai = createFakeRestaurantAi();
    const failing: OfficialMenuReader = async () => {
      throw new OfficialMenuError('down');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    readyId(await lookupMenu(db, userId, ai, 'steers', signal(), NOW, failing));
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('official menu failed'));
    spy.mockRestore();
  });

  it("refresh reads a saved chain's own menu again and keeps what the owner changed", async () => {
    const { db, userId } = await setup();
    // Saved before the chain had a reader, from search results.
    const fake = createFakeRestaurantAi();
    const ai: RestaurantAi = {
      ...fake,
      async readMenu(r, results, s) {
        return { ...(await fake.readMenu(r, results, s)), restaurant: 'Burger King' };
      },
    };
    const draft = draftOf(await lookupMenu(db, userId, ai, 'Zanzibar Grill', signal(), NOW, officialFor(null).reader));
    const id = readyId(await acceptMenu(db, userId, ai, draft, null, signal(), NOW));
    await db
      .update(restaurantDish)
      .set({ basis: 'owner', kcal: 700 })
      .where(and(eq(restaurantDish.restaurantId, id), eq(restaurantDish.name, 'Grilled hake')));

    const { asked, reader } = officialFor(OFFICIAL);
    const again = createFakeRestaurantAi();
    expect(readyId(await refreshMenu(db, userId, again, id, signal(), LATER, reader))).toBe(id);
    expect(asked).toEqual(['Burger King']);
    expect(again.calls).toEqual([]);
    const view = await loadRestaurant(db, userId, id);
    expect(view.menuDay).toBe('2026-12-20');
    expect(view.dishes).toHaveLength(23);
    expect(view.dishes.find((d) => d.name === 'Grilled hake')).toMatchObject({ basis: 'owner', figure: { kcal: 700 } });
    expect(view.dishes.find((d) => d.name === 'WHOPPER')?.basis).toBe('menu');
  });
});

describe('owners', () => {
  it('another owner sees nothing', async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    const draft = draftOf(
      await lookupMenu(db, userId, createFakeRestaurantAi(), 'Zanzibar Grill Pofadder', signal(), NOW),
    );
    const other = await addOtherUser(db);
    const ai = createFakeRestaurantAi();

    expect(await findRestaurant(db, other, 'steers')).toBeNull();
    await expect(loadRestaurant(db, other, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(refreshMenu(db, other, ai, id, signal(), NOW)).rejects.toBeInstanceOf(NotFoundError);
    await expect(acceptMenu(db, other, ai, draft, id, signal(), NOW)).rejects.toBeInstanceOf(NotFoundError);
    await expect(touchRestaurant(db, other, id, NOW)).rejects.toBeInstanceOf(NotFoundError);
    expect(ai.calls).toEqual([]);
    expect(await recentRestaurants(db, other)).toEqual([]);
    expect((await loadRestaurant(db, userId, id)).dishes).toHaveLength(7);
  });

  it("a second owner's lookup saves their own restaurant and leaves the first one's alone", async () => {
    const { db, userId } = await setup();
    const id = readyId(await lookupMenu(db, userId, createFakeRestaurantAi(), 'steers', signal(), NOW));
    const before = await loadRestaurant(db, userId, id);
    const other = await addOtherUser(db);

    const ai = createFakeRestaurantAi();
    const otherId = readyId(await lookupMenu(db, other, ai, 'steers', signal(), LATER));
    expect(ai.calls).toEqual(['search', 'readMenu', 'estimate']);
    expect(otherId).not.toBe(id);
    expect((await rowCounts(db)).restaurants).toBe(2);
    expect((await loadRestaurant(db, other, otherId)).dishes).toHaveLength(7);

    expect(await loadRestaurant(db, userId, id)).toEqual(before);
    const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(row.menuReadAt?.toISOString()).toBe(NOW.toISOString());
  });

  it('a malformed id is not found', async () => {
    const { db, userId } = await setup();
    await expect(loadRestaurant(db, userId, 'not-an-id')).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      refreshMenu(db, userId, createFakeRestaurantAi(), 'not-an-id', signal(), NOW),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('recentRestaurants', () => {
  it('recent lists six, newest first', async () => {
    const { db, userId } = await setup();
    const rows = await db
      .insert(restaurant)
      .values(
        Array.from({ length: 7 }, (_, i) => ({
          userId,
          name: `Place ${i}`,
          normName: `place ${i}`,
          lastUsedAt: new Date(Date.UTC(2026, 11, 1 + i)),
        })),
      )
      .returning();
    await touchRestaurant(db, userId, rows[0].id, NOW);
    expect(await recentRestaurants(db, userId)).toEqual([
      { id: rows[0].id, name: 'Place 0' },
      { id: rows[6].id, name: 'Place 6' },
      { id: rows[5].id, name: 'Place 5' },
      { id: rows[4].id, name: 'Place 4' },
      { id: rows[3].id, name: 'Place 3' },
      { id: rows[2].id, name: 'Place 2' },
    ]);
  });
});

describe('findRestaurant', () => {
  it('matches the name before what was typed, newest use first', async () => {
    const { db, userId } = await setup();
    const day = (d: number) => new Date(Date.UTC(2026, 0, d));
    const [byName, , usedLast] = await db
      .insert(restaurant)
      .values([
        { userId, name: 'Rosebank Grill', normName: 'rosebank grill', lastUsedAt: day(1) },
        { userId, name: 'Typed grill', normName: 'typed grill', typedName: 'rosebank grill', lastUsedAt: day(9) },
        { userId, name: 'Used last', normName: 'used last', typedName: 'steers rosebank', lastUsedAt: day(3) },
        { userId, name: 'Used before', normName: 'used before', typedName: 'steers rosebank', lastUsedAt: day(2) },
      ])
      .returning();
    expect(await findRestaurant(db, userId, 'The Rosebank Grill!')).toBe(byName.id);
    expect(await findRestaurant(db, userId, 'Steers, Rosebank')).toBe(usedLast.id);
    expect(await findRestaurant(db, userId, 'nowhere')).toBeNull();
    expect(await findRestaurant(db, userId, '!!')).toBeNull();
  });

  it('a saved name followed by an area opens that restaurant, the longest name winning', async () => {
    const { db, userId } = await setup();
    const [steers, steersRosebank, theGrill] = await db
      .insert(restaurant)
      .values([
        { userId, name: 'Steers', normName: 'steers', lastUsedAt: new Date(Date.UTC(2026, 0, 9)) },
        { userId, name: 'Steers Rosebank', normName: 'steers rosebank', lastUsedAt: new Date(Date.UTC(2026, 0, 1)) },
        { userId, name: 'The Grill', normName: 'grill' },
      ])
      .returning();
    expect(await findRestaurant(db, userId, 'Steers Sandton')).toBe(steers.id);
    expect(await findRestaurant(db, userId, 'steers rosebank mall')).toBe(steersRosebank.id);
    expect(await findRestaurant(db, userId, 'Grill, Camps Bay')).toBe(theGrill.id);
    // A saved name must start what was typed, as whole words.
    expect(await findRestaurant(db, userId, 'hussar grill')).toBeNull();
    expect(await findRestaurant(db, userId, 'steersville')).toBeNull();
    expect(await findRestaurant(db, await addOtherUser(db), 'steers sandton')).toBeNull();
  });
});
