import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BURGER_KING_SOURCE,
  OfficialMenuError,
  burgerKingDishes,
  isBurgerKing,
  readOfficialMenu,
} from './official-menus';

const figures = (calories: number | null, proteins = 10, carbohydrates = 20, fat = 5) => ({
  calories,
  proteins,
  carbohydrates,
  fat,
  salt: 1,
});

/** Cut down from what Burger King South Africa's Nutrition Explorer menu gave on 2026-12-22. */
const BODY = {
  result: {
    sections: [
      {
        name: 'Favourites',
        entries: [{ name: 'WHOPPER® King Box', nutrition: null, chosen: { name: 'Whopper® King Box', nutrition: null } }],
      },
      {
        name: 'WHOPPERS®',
        entries: [
          { name: 'WHOPPER®', nutrition: figures(566.92, 33.4, 50.9, 25.2), chosen: null },
          { name: 'Bacon King ', nutrition: figures(983.987), chosen: null },
          { name: 'No figures', nutrition: null, chosen: null },
          { name: 'Half figures', nutrition: { calories: 400, proteins: null, carbohydrates: 30, fat: 10 }, chosen: null },
        ],
      },
      { name: ' King Jr', entries: [{ name: 'King Jr Burger', nutrition: figures(222.75), chosen: null }] },
      {
        name: 'Sides',
        entries: [
          { name: 'Medium Fries', nutrition: figures(167.03), chosen: null },
          {
            name: 'Mozzarella Cheese Sticks',
            nutrition: null,
            chosen: { name: '4-piece Mozzarella Cheese Sticks ', nutrition: figures(414.3) },
          },
        ],
      },
      {
        name: 'Desserts',
        entries: [
          { name: 'Vanilla King Shake', nutrition: null, chosen: { name: 'Small Vanilla King Shake', nutrition: figures(337.7) } },
          { name: 'Chocolate CuppaCake®️', nutrition: figures(494.55), chosen: null },
        ],
      },
      {
        name: 'Cold Beverages',
        entries: [
          { name: 'Vanilla King Shake', nutrition: null, chosen: { name: 'Small Vanilla King Shake', nutrition: figures(337.7) } },
          { name: 'Water ', nutrition: null, chosen: { name: 'Water Still', nutrition: figures(0, 0, 0, 0) } },
          { name: 'Pepsi', nutrition: null, chosen: { name: 'Small Pepsi', nutrition: figures(127.868, 0, 33, 0) } },
        ],
      },
      { name: 'Hot Beverages', entries: [{ name: 'Cappuccino', nutrition: null, chosen: { name: 'Short Cappuccino', nutrition: figures(57.36) } }] },
    ],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isBurgerKing', () => {
  it('is Burger King typed any way, with or without an area', () => {
    for (const typed of ['Burger King', 'burger king', 'BURGER-KING', 'Burger King Rosebank']) {
      expect(isBurgerKing(typed)).toBe(true);
    }
  });

  it('is not another name that shares a word', () => {
    for (const typed of ['Burger Kingdom', 'King Burger', 'Burger', 'Steers']) {
      expect(isBurgerKing(typed)).toBe(false);
    }
  });
});

describe('burgerKingDishes', () => {
  const dishes = burgerKingDishes(BODY);
  const byName = new Map(dishes.map((d) => [d.name, d]));

  it('takes each figure as published', () => {
    expect(byName.get('WHOPPER')).toEqual({
      name: 'WHOPPER',
      type: 'main',
      figure: { kcal: 566.92, proteinG: 33.4, carbsG: 50.9, fatG: 25.2 },
    });
  });

  it('types each dish by its section', () => {
    expect(byName.get('Medium Fries')?.type).toBe('side');
    expect(byName.get('Chocolate CuppaCake')?.type).toBe('dessert');
    expect(byName.get('Small Pepsi')?.type).toBe('drink');
    expect(byName.get('Short Cappuccino')?.type).toBe('drink');
  });

  it('names a dish with sizes by its default size, the size its figure is for', () => {
    expect(byName.get('4-piece Mozzarella Cheese Sticks')?.figure.kcal).toBe(414.3);
    expect(byName.has('Mozzarella Cheese Sticks')).toBe(false);
  });

  it('keeps a dish listed twice once, in its first section', () => {
    expect(dishes.filter((d) => d.name === 'Small Vanilla King Shake')).toHaveLength(1);
    expect(byName.get('Small Vanilla King Shake')?.type).toBe('dessert');
  });

  it("leaves out combos, the kids' menu, nothing to count, and dishes without every figure", () => {
    expect(dishes.map((d) => d.name)).toEqual([
      'WHOPPER',
      'Bacon King',
      'Medium Fries',
      '4-piece Mozzarella Cheese Sticks',
      'Small Vanilla King Shake',
      'Chocolate CuppaCake',
      'Small Pepsi',
      'Short Cappuccino',
    ]);
  });

  it('refuses an answer in another shape', () => {
    expect(() => burgerKingDishes({ result: null })).toThrow(OfficialMenuError);
    expect(() => burgerKingDishes({ nope: 1 })).toThrow(OfficialMenuError);
  });
});

describe('readOfficialMenu', () => {
  const signal = () => new AbortController().signal;

  it('asks nothing for another restaurant', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await readOfficialMenu('Steers', signal())).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reads Burger King's published menu", async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(BODY));
    const menu = await readOfficialMenu('Burger King Rosebank', signal());
    expect(menu?.restaurant).toBe('Burger King');
    expect(menu?.sourceUrl).toBe(BURGER_KING_SOURCE);
    expect(menu?.dishes).toHaveLength(8);
    const url = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(url.hostname).toBe('czqk28jt.apicdn.sanity.io');
    expect(url.pathname).toContain('/data/query/prod_bk_za');
    expect(url.searchParams.get('query')).toContain('6327c22b-5eb4-439c-9d51-04b74c32ec14');
  });

  it('fails when the answer is an error or holds no dishes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('down', { status: 503 }));
    await expect(readOfficialMenu('Burger King', signal())).rejects.toThrow(OfficialMenuError);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ result: { sections: [] } }));
    await expect(readOfficialMenu('Burger King', signal())).rejects.toThrow(OfficialMenuError);
  });

  it('fails when the request does', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await expect(readOfficialMenu('Burger King', signal())).rejects.toThrow(OfficialMenuError);
  });
});
