import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BURGER_KING_SOURCE,
  OfficialMenuError,
  STEERS_SOURCE,
  burgerKingDishes,
  isBurgerKing,
  isSteers,
  readOfficialMenu,
  steersDishes,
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

const steersItem = (
  h1copy: string | null,
  kJ: string,
  energy: string,
  protein: string,
  carb: string,
  fat: string,
  name = 'short name',
) => ({
  name,
  h1copy,
  kJ: [kJ, '', ''],
  kJ_h: ['1', '', ''],
  nutritional: [{ carb, protein, fat, energy, sodium: '100', dietary: '1' }],
  nutritional_h: [{ carb: '1', protein: '1', fat: '1', energy: '1' }],
});

/** Cut down from the data in Steers South Africa's nutritional guide page on 2026-12-22. */
const STEERS_PROPS = {
  RealBreakfast: [
    steersItem('Bacon, Cheese, Egg & Tomato Breakfast Bun', '2437', '2437.05', '27.01', '70.85', '21.03'),
    // Its kJ says 1891, its figures are another bun's.
    steersItem('Egg Breakfast Bun', '1891', '3108.49', '39.53', '71.95', '33.83'),
    steersItem('Black Coffee', '71', '71', '-', '-', '-'),
  ],
  RealBurgers: [
    steersItem('Classic Steers Burger', '2735', '2734.99', '30.99', '76.68', '25.65'),
    steersItem('Mega Ribster Burger', '4319', '4658.4', '60.41', '84.07', '60.53'),
    steersItem('Phanda Cheesy BBQ Triple Burger', '2010', '2010', '39', '37', '39'),
    steersItem('Phanda Chicken Burger', '', '', '', '', ''),
    steersItem('Big Bacon King Steer Burger', '', '4658.4', '60.41', '84.07', '60.53'),
    steersItem('Classic  Steers Burger ', '2735', '2734.99', '30.99', '76.68', '25.65'),
  ],
  RealChicken: [steersItem('Half Flame-Grilled Chicken', '', '5184', '64.44', '34.82', '91.72')],
  RealSharing: [steersItem('Mix It Up Family Meal for 4', '', '17639.93', '155.01', '330.32', '256.04')],
  RealTreats: [
    steersItem('Bar One® Milkshake', '', '1738.6', '7.6', '57.7', '17.5', ' Bar-One<sup>®</sup>'),
    steersItem('Classic Ice Cream Cone', '', '728', '-', '-', '-'),
  ],
  RealSides: [
    steersItem('Famous Hand-Cut Chips', '', '2598.87', '3.9', '26.25', '56'),
    steersItem('Coleslaw', '961', '961', '6.53', '6.94', '7.72'),
    steersItem(null, '', '1000', '8', '45', '3', 'Mini <b>Loaf</b>'),
  ],
  seo: { title: 'Nutritional Guide' },
};

const steersPage = (pageProps: unknown) =>
  `<!DOCTYPE html><html><head><script type="application/ld+json">{"@type":"WebPage"}</script></head><body>` +
  `<div id="__next"></div><script id="__NEXT_DATA__" type="application/json">` +
  JSON.stringify({ props: { pageProps, __N_SSG: true }, page: '/nutritional-guide' }) +
  `</script></body></html>`;

const STEERS_PAGE = steersPage(STEERS_PROPS);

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

describe('isSteers', () => {
  it('is Steers typed any way, with or without an area', () => {
    for (const typed of ['Steers', 'steers', 'STEERS', 'Steers Rosebank']) {
      expect(isSteers(typed)).toBe(true);
    }
  });

  it('is not another name that starts the same', () => {
    for (const typed of ['Steersman', 'The Steer House', 'Burger King']) {
      expect(isSteers(typed)).toBe(false);
    }
  });
});

describe('steersDishes', () => {
  const dishes = steersDishes(STEERS_PAGE);
  const byName = new Map(dishes.map((d) => [d.name, d]));

  it('turns the published kJ into kcal and keeps the macros as published', () => {
    expect(byName.get('Classic Steers Burger')).toEqual({
      name: 'Classic Steers Burger',
      type: 'main',
      figure: { kcal: 653.7, proteinG: 30.99, carbsG: 76.68, fatG: 25.65 },
    });
    expect(byName.get('Half Flame-Grilled Chicken')?.figure.kcal).toBe(1239);
  });

  it('types each dish by its section', () => {
    expect(byName.get('Bacon, Cheese, Egg & Tomato Breakfast Bun')?.type).toBe('main');
    expect(byName.get('Bar One Milkshake')?.type).toBe('dessert');
    expect(byName.get('Famous Hand-Cut Chips')?.type).toBe('side');
  });

  it('names a dish by its full heading, or its short name without markup when there is none', () => {
    expect(byName.has('Bar One Milkshake')).toBe(true);
    expect(byName.get('Mini Loaf')?.type).toBe('side');
  });

  it('leaves out figures that disagree with themselves, missing figures, and meals over 4000 kcal', () => {
    expect(dishes.map((d) => d.name)).toEqual([
      'Bacon, Cheese, Egg & Tomato Breakfast Bun',
      'Classic Steers Burger',
      'Big Bacon King Steer Burger',
      'Half Flame-Grilled Chicken',
      'Bar One Milkshake',
      'Famous Hand-Cut Chips',
      'Mini Loaf',
    ]);
  });

  it('refuses a page without the menu data', () => {
    expect(() => steersDishes('<html><body>Down for maintenance</body></html>')).toThrow(OfficialMenuError);
    expect(() =>
      steersDishes('<script id="__NEXT_DATA__" type="application/json">{not json</script>'),
    ).toThrow(OfficialMenuError);
    expect(() => steersDishes(steersPage(null))).toThrow(OfficialMenuError);
  });
});

describe('readOfficialMenu', () => {
  const signal = () => new AbortController().signal;

  it('asks nothing for another restaurant', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await readOfficialMenu("Nando's", signal())).toBeNull();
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
  it("reads Steers' published nutritional guide", async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(STEERS_PAGE));
    const menu = await readOfficialMenu('Steers Rosebank', signal());
    expect(menu?.restaurant).toBe('Steers');
    expect(menu?.sourceUrl).toBe(STEERS_SOURCE);
    expect(menu?.dishes).toHaveLength(7);
    expect(String(fetchSpy.mock.calls[0][0])).toBe('https://steers.co.za/nutritional-guide/');
  });

  it("fails when Steers' page is an error or holds no dishes", async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('down', { status: 503 }));
    await expect(readOfficialMenu('Steers', signal())).rejects.toThrow(OfficialMenuError);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(steersPage({ RealBurgers: [] })));
    await expect(readOfficialMenu('Steers', signal())).rejects.toThrow(OfficialMenuError);
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(readOfficialMenu('Steers', signal())).rejects.toThrow(OfficialMenuError);
  });
});
