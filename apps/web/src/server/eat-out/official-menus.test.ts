import { afterEach, describe, expect, it, vi } from "vitest";
import { macrosAgree } from "@/domain/dish-figures";
import { normaliseName } from "@/domain/nutrition";
import {
  BURGER_KING_SOURCE,
  NANDOS_MENU_URL,
  NANDOS_SOURCE,
  OfficialMenuError,
  ROMANS_SOURCE,
  STEERS_SOURCE,
  burgerKingDishes,
  isBurgerKing,
  isNandos,
  isRomans,
  isSteers,
  nandosDishes,
  readOfficialMenu,
  romansDishes,
  steersDishes,
} from "./official-menus";

const figures = (
  calories: number | null,
  proteins = 10,
  carbohydrates = 20,
  fat = 5,
  fiber?: number,
) => ({
  calories,
  proteins,
  carbohydrates,
  fat,
  fiber,
  salt: 1,
});

/** Cut down from what Burger King South Africa's Nutrition Explorer menu gave on 2026-12-22. */
const BODY = {
  result: {
    sections: [
      {
        name: "Favourites",
        entries: [
          {
            name: "WHOPPER® King Box",
            nutrition: null,
            chosen: { name: "Whopper® King Box", nutrition: null },
          },
        ],
      },
      {
        name: "WHOPPERS®",
        entries: [
          {
            name: "WHOPPER®",
            nutrition: figures(566.92, 33.4, 50.9, 25.2),
            chosen: null,
          },
          { name: "Bacon King ", nutrition: figures(983.987), chosen: null },
          { name: "No figures", nutrition: null, chosen: null },
          {
            name: "Half figures",
            nutrition: {
              calories: 400,
              proteins: null,
              carbohydrates: 30,
              fat: 10,
            },
            chosen: null,
          },
        ],
      },
      {
        name: " King Jr",
        entries: [
          { name: "King Jr Burger", nutrition: figures(222.75), chosen: null },
        ],
      },
      {
        name: "Sides",
        entries: [
          { name: "Medium Fries", nutrition: figures(167.03), chosen: null },
          {
            name: "Mozzarella Cheese Sticks",
            nutrition: null,
            chosen: {
              name: "4-piece Mozzarella Cheese Sticks ",
              nutrition: figures(414.3),
            },
          },
        ],
      },
      {
        name: "Desserts",
        entries: [
          {
            name: "Vanilla King Shake",
            nutrition: null,
            chosen: {
              name: "Small Vanilla King Shake",
              nutrition: figures(337.7),
            },
          },
          {
            name: "Chocolate CuppaCake®️",
            nutrition: figures(494.55),
            chosen: null,
          },
        ],
      },
      {
        name: "Cold Beverages",
        entries: [
          {
            name: "Vanilla King Shake",
            nutrition: null,
            chosen: {
              name: "Small Vanilla King Shake",
              nutrition: figures(337.7),
            },
          },
          {
            name: "Water ",
            nutrition: null,
            chosen: { name: "Water Still", nutrition: figures(0, 0, 0, 0) },
          },
          {
            name: "Pepsi",
            nutrition: null,
            chosen: {
              name: "Small Pepsi",
              nutrition: figures(127.868, 0, 33, 0),
            },
          },
        ],
      },
      {
        name: "Hot Beverages",
        entries: [
          {
            name: "Cappuccino",
            nutrition: null,
            chosen: { name: "Short Cappuccino", nutrition: figures(57.36) },
          },
        ],
      },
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
  name = "short name",
) => ({
  name,
  h1copy,
  kJ: [kJ, "", ""],
  kJ_h: ["1", "", ""],
  nutritional: [{ carb, protein, fat, energy, sodium: "100", dietary: "1" }],
  nutritional_h: [{ carb: "1", protein: "1", fat: "1", energy: "1" }],
});

/** Cut down from the data in Steers South Africa's nutritional guide page on 2026-12-22. */
const STEERS_PROPS = {
  RealBreakfast: [
    steersItem(
      "Bacon, Cheese, Egg & Tomato Breakfast Bun",
      "2437",
      "2437.05",
      "27.01",
      "70.85",
      "21.03",
    ),
    // Its kJ says 1891, its figures are another bun's.
    steersItem(
      "Egg Breakfast Bun",
      "1891",
      "3108.49",
      "39.53",
      "71.95",
      "33.83",
    ),
    steersItem("Black Coffee", "71", "71", "-", "-", "-"),
  ],
  RealBurgers: [
    steersItem(
      "Classic Steers Burger",
      "2735",
      "2734.99",
      "30.99",
      "76.68",
      "25.65",
    ),
    steersItem(
      "Mega Ribster Burger",
      "4319",
      "4658.4",
      "60.41",
      "84.07",
      "60.53",
    ),
    steersItem(
      "Phanda Cheesy BBQ Triple Burger",
      "2010",
      "2010",
      "39",
      "37",
      "39",
    ),
    steersItem("Phanda Chicken Burger", "", "", "", "", ""),
    steersItem(
      "Big Bacon King Steer Burger",
      "",
      "4658.4",
      "60.41",
      "84.07",
      "60.53",
    ),
    steersItem(
      "Classic  Steers Burger ",
      "2735",
      "2734.99",
      "30.99",
      "76.68",
      "25.65",
    ),
  ],
  RealChicken: [
    steersItem(
      "Half Flame-Grilled Chicken",
      "",
      "5184",
      "64.44",
      "34.82",
      "91.72",
    ),
  ],
  RealSharing: [
    steersItem(
      "Mix It Up Family Meal for 4",
      "",
      "17639.93",
      "155.01",
      "330.32",
      "256.04",
    ),
  ],
  RealTreats: [
    steersItem(
      "Bar One® Milkshake",
      "",
      "1738.6",
      "7.6",
      "57.7",
      "17.5",
      " Bar-One<sup>®</sup>",
    ),
    steersItem("Classic Ice Cream Cone", "", "728", "-", "-", "-"),
  ],
  RealSides: [
    steersItem("Famous Hand-Cut Chips", "", "2598.87", "3.9", "26.25", "56"),
    steersItem("Coleslaw", "961", "961", "6.53", "6.94", "7.72"),
    steersItem(null, "", "1000", "8", "45", "3", "Mini <b>Loaf</b>"),
  ],
  seo: { title: "Nutritional Guide" },
};

const steersPage = (pageProps: unknown) =>
  `<!DOCTYPE html><html><head><script type="application/ld+json">{"@type":"WebPage"}</script></head><body>` +
  `<div id="__next"></div><script id="__NEXT_DATA__" type="application/json">` +
  JSON.stringify({
    props: { pageProps, __N_SSG: true },
    page: "/nutritional-guide",
  }) +
  `</script></body></html>`;

const STEERS_PAGE = steersPage(STEERS_PROPS);

const ENERGY = "b02c19db";
const PROTEIN = "e7d1087f";
const CARBS = "d79a253c";
const SUGAR = "69181f3d";
const FAT = "40032d16";
const FIBRE = "5c1f0a77";

/** Nando's figures are per 100 g, energy in kJ though its unit says calories. */
const per100g = (
  energy: number,
  protein: number,
  carbs: number,
  fat: number,
  servingEnergy?: number,
  fibre?: string,
) => [
  {
    destinationType: "PRODUCT_NUTRITIONAL_COMPONENT_DEFINITION",
    destinationId: ENERGY,
    weight: String(energy),
    perServingWeight: servingEnergy,
  },
  {
    destinationType: "PRODUCT_NUTRITIONAL_COMPONENT_DEFINITION",
    destinationId: PROTEIN,
    displayOrder: 1,
    weight: String(protein),
  },
  {
    destinationType: "PRODUCT_NUTRITIONAL_COMPONENT_DEFINITION",
    destinationId: CARBS,
    displayOrder: 2,
    weight: String(carbs),
  },
  {
    destinationType: "PRODUCT_NUTRITIONAL_COMPONENT_DEFINITION",
    destinationId: SUGAR,
    displayOrder: 3,
    weight: "1",
  },
  {
    destinationType: "PRODUCT_NUTRITIONAL_COMPONENT_DEFINITION",
    destinationId: FAT,
    displayOrder: 4,
    weight: String(fat),
  },
  ...(fibre === undefined
    ? []
    : [
        {
          destinationType: "PRODUCT_NUTRITIONAL_COMPONENT_DEFINITION",
          destinationId: FIBRE,
          displayOrder: 5,
          weight: fibre,
        },
      ]),
];

type NandosItem = {
  id: string;
  name: string;
  servingSize?: number | null;
  nutritionalComponents?: unknown[] | null;
  combo?: boolean;
  unsold?: boolean;
};

const nandosItem = (
  id: string,
  name: string,
  servingSize: number | null,
  figures: unknown[] | null,
  more: Partial<NandosItem> = {},
): NandosItem => ({
  id,
  name,
  servingSize,
  nutritionalComponents: figures,
  ...more,
});

const product = (
  id: string,
): { destinationType: string; destinationId: string } => ({
  destinationType: "PRODUCT_DEFINITION",
  destinationId: id,
});
const category = (
  id: string,
): { destinationType: string; destinationId: string } => ({
  destinationType: "CATEGORY_DEFINITION",
  destinationId: id,
});

/** Cut down from the menu Nando's South Africa's ordering site read on 2026-12-22. */
function nandosBody(sections = true) {
  const items: NandosItem[] = [
    nandosItem(
      "quarter",
      "1/4 Chicken (on its own)",
      160,
      per100g(861, 27.7, 0, 10.5, undefined, "<0.2"),
    ),
    nandosItem(
      "quarter-side",
      "1/4 Chicken + any Single Side",
      380,
      per100g(861, 27.7, 0, 10.5),
      { combo: true },
    ),
    nandosItem(
      "garlic",
      "Garlic Roll with Cheese",
      70,
      per100g(2974, 28, 66, 40),
    ),
    nandosItem(
      "caesar",
      "Chicken Caesar Salad",
      335,
      per100g(516, 12.1, 2, 7.4, 1729),
    ),
    nandosItem(
      "veg-salad",
      "The Grande Salad (Veg)",
      430,
      per100g(43, 3, 6, 7),
    ),
    nandosItem(
      "bowl",
      "Roasted Corn & Red Pepper Boujee Bowl with Halloumi",
      null,
      per100g(829, 6.7, 17, 10.5, 2487),
    ),
    nandosItem(
      "burger",
      " Chicken Burger  (on its own)",
      230,
      per100g(702, 15, 12, 5),
    ),
    nandosItem(
      "rice",
      "Spicy Rice (Single)",
      150,
      per100g(628, 3, 26, 3.1, 942, "1.9"),
    ),
    nandosItem(
      "corn",
      "Corn Medley (Single)",
      115,
      per100g(381, 3.7, 7, 4.7, 591),
    ),
    nandosItem("dip", "PERinaise Dip", 60, per100g(972, 1, 14, 20)),
    nandosItem("hot-sauce", "Hot PERi-PERi Sauce", 20, per100g(314, 1, 10, 4)),
    nandosItem("coke", "Coke (Buddy)", null, null),
    nandosItem(
      "churros",
      "Churros & Chocolate Sauce",
      null,
      per100g(1097, 6, 41, 8),
    ),
    nandosItem("shake", "Bar.One® Shake", 300, per100g(558, 2, 13, 8.3)),
    nandosItem(
      "kids",
      "Nandinos Strips & Chips",
      145,
      per100g(744, 21, 1, 10),
      { combo: false },
    ),
    nandosItem("gone", "Old Platter", 300, per100g(700, 10, 10, 10), {
      unsold: true,
    }),
  ];
  const categories = [
    {
      id: "popular",
      name: "Most Popular",
      children: [product("churros"), product("caesar")],
    },
    { id: "starters", name: "Starters", children: [product("garlic")] },
    {
      id: "bowls",
      name: "Bowls & Salads",
      children: [product("caesar"), product("veg-salad"), product("bowl")],
    },
    {
      id: "classics",
      name: "The Classics",
      children: [
        product("quarter-side"),
        { ...product("quarter"), displayOrder: -1 },
        product("gone"),
      ],
    },
    {
      id: "bpw",
      name: "Burgers, Pitas and Wraps ",
      children: [category("burgers")],
    },
    {
      id: "burgers",
      name: "Burgers",
      children: [product("burger"), category("bpw")],
    },
    {
      id: "sides",
      name: "The Side Show",
      children: [category("rice-cat"), product("corn")],
    },
    { id: "rice-cat", name: "Spicy Rice", children: [product("rice")] },
    {
      id: "extras",
      name: "Extras",
      children: [product("dip"), category("sauces")],
    },
    {
      id: "sauces",
      name: "125g Nando's Sauces",
      children: [product("hot-sauce")],
    },
    { id: "drinks", name: "Drinks", children: [product("coke")] },
    {
      id: "treats",
      name: "Treats",
      children: [product("churros"), product("shake")],
    },
    { id: "nandinos", name: "Nandinos", children: [product("kids")] },
    {
      id: "promos",
      name: "Promos",
      children: [
        { destinationType: "PROMOTION_DEFINITION", destinationId: "p1" },
      ],
    },
  ];
  const roots = [
    "popular",
    "promos",
    "starters",
    "bowls",
    "classics",
    "bpw",
    "sides",
    "extras",
    "drinks",
    "treats",
    "nandinos",
    "missing",
  ];
  return {
    status: "success",
    data: {
      menu: {
        id: "menu-1",
        products: items
          .filter((i) => !i.unsold)
          .map((i) => ({
            id: `p-${i.id}`,
            productDefinitionId: i.id,
            productType: i.combo ? "COMBO" : "SIMPLE",
            price: 1000,
          })),
        productDefinitions: items.map((i) => ({
          id: i.id,
          name: i.name,
          servingSize: i.servingSize,
          nutritionalComponents: i.nutritionalComponents,
        })),
        nutritionalComponents: [
          { id: ENERGY, name: "Energy", unit: "CALORIES" },
          { id: PROTEIN, name: "Protein", unit: "GRAMS" },
          { id: CARBS, name: "Glycaemic Carbohydrate", unit: "GRAMS" },
          {
            id: SUGAR,
            name: "Of which total sugar",
            unit: "GRAMS",
            subComponent: true,
          },
          { id: FAT, name: "Total Fat", unit: "GRAMS" },
          { id: FIBRE, name: "Dietary Fibre", unit: "GRAMS" },
        ],
        rootCategories: sections ? roots.map((id) => category(id)) : [],
        categories,
      },
    },
  };
}

const NANDOS_BODY = nandosBody();

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isBurgerKing", () => {
  it("is Burger King typed any way, with or without an area", () => {
    for (const typed of [
      "Burger King",
      "burger king",
      "BURGER-KING",
      "Burger King Rosebank",
    ]) {
      expect(isBurgerKing(typed)).toBe(true);
    }
  });

  it("is not another name that shares a word", () => {
    for (const typed of ["Burger Kingdom", "King Burger", "Burger", "Steers"]) {
      expect(isBurgerKing(typed)).toBe(false);
    }
  });
});

describe("burgerKingDishes", () => {
  const dishes = burgerKingDishes(BODY);
  const byName = new Map(dishes.map((d) => [d.name, d]));

  it("takes each figure as published", () => {
    expect(byName.get("WHOPPER")).toEqual({
      name: "WHOPPER",
      type: "main",
      figure: { kcal: 566.92, proteinG: 33.4, carbsG: 50.9, fatG: 25.2, fibreG: null },
    });
  });

  it("reads the published fibre, but not a 0 on a main or side full of carbs", () => {
    const item = (name: string, nutrition: unknown) => ({
      name,
      nutrition,
      chosen: null,
    });
    const read = burgerKingDishes({
      result: {
        sections: [
          {
            name: "Burgers",
            entries: [
              item("Whopper", figures(567, 33, 51, 25, 3.1)),
              item("Boerewors Burger", figures(600, 25, 54, 30, 0)),
              item("Nuggets", figures(250, 14, 15, 15, 0)),
              item("No row", figures(500, 20, 40, 25)),
              item("Not a figure", figures(500, 20, 40, 25, 1001)),
            ],
          },
          {
            name: "Sides",
            entries: [item("Fries", figures(300, 4, 40, 14, 0))],
          },
          {
            name: "Beverages",
            entries: [item("Cola", figures(128, 0, 33, 0, 0))],
          },
          {
            name: "Desserts",
            entries: [item("Sundae", figures(300, 5, 45, 10, 0))],
          },
        ],
      },
    });
    expect(read.map((d) => [d.name, d.figure.fibreG])).toEqual([
      ["Whopper", 3.1],
      ["Boerewors Burger", null],
      ["Nuggets", 0],
      ["No row", null],
      ["Not a figure", null],
      ["Fries", null],
      ["Cola", 0],
      ["Sundae", 0],
    ]);
  });

  it("types each dish by its section", () => {
    expect(byName.get("Medium Fries")?.type).toBe("side");
    expect(byName.get("Chocolate CuppaCake")?.type).toBe("dessert");
    expect(byName.get("Small Pepsi")?.type).toBe("drink");
    expect(byName.get("Short Cappuccino")?.type).toBe("drink");
  });

  it("names a dish with sizes by its default size, the size its figure is for", () => {
    expect(byName.get("4-piece Mozzarella Cheese Sticks")?.figure.kcal).toBe(
      414.3,
    );
    expect(byName.has("Mozzarella Cheese Sticks")).toBe(false);
  });

  it("keeps a dish listed twice once, in its first section", () => {
    expect(
      dishes.filter((d) => d.name === "Small Vanilla King Shake"),
    ).toHaveLength(1);
    expect(byName.get("Small Vanilla King Shake")?.type).toBe("dessert");
  });

  it("leaves out combos, the kids' menu, nothing to count, and dishes without every figure", () => {
    expect(dishes.map((d) => d.name)).toEqual([
      "WHOPPER",
      "Bacon King",
      "Medium Fries",
      "4-piece Mozzarella Cheese Sticks",
      "Small Vanilla King Shake",
      "Chocolate CuppaCake",
      "Small Pepsi",
      "Short Cappuccino",
    ]);
  });

  it("refuses an answer in another shape", () => {
    expect(() => burgerKingDishes({ result: null })).toThrow(OfficialMenuError);
    expect(() => burgerKingDishes({ nope: 1 })).toThrow(OfficialMenuError);
  });
});

describe("isSteers", () => {
  it("is Steers typed any way, with or without an area", () => {
    for (const typed of ["Steers", "steers", "STEERS", "Steers Rosebank"]) {
      expect(isSteers(typed)).toBe(true);
    }
  });

  it("is not another name that starts the same", () => {
    for (const typed of ["Steersman", "The Steer House", "Burger King"]) {
      expect(isSteers(typed)).toBe(false);
    }
  });
});

describe("steersDishes", () => {
  const dishes = steersDishes(STEERS_PAGE);
  const byName = new Map(dishes.map((d) => [d.name, d]));

  it("gives no dish a fibre figure", () => {
    expect(dishes.every((d) => d.figure.fibreG === null)).toBe(true);
  });

  it("turns the published kJ into kcal and keeps the macros as published", () => {
    expect(byName.get("Classic Steers Burger")).toEqual({
      name: "Classic Steers Burger",
      type: "main",
      figure: { kcal: 653.7, proteinG: 30.99, carbsG: 76.68, fatG: 25.65, fibreG: null },
    });
    expect(byName.get("Half Flame-Grilled Chicken")?.figure.kcal).toBe(1239);
  });

  it("types each dish by its section", () => {
    expect(byName.get("Bacon, Cheese, Egg & Tomato Breakfast Bun")?.type).toBe(
      "main",
    );
    expect(byName.get("Bar One Milkshake")?.type).toBe("dessert");
    expect(byName.get("Famous Hand-Cut Chips")?.type).toBe("side");
  });

  it("names a dish by its full heading, or its short name without markup when there is none", () => {
    expect(byName.has("Bar One Milkshake")).toBe(true);
    expect(byName.get("Mini Loaf")?.type).toBe("side");
  });

  it("leaves out figures that disagree with themselves, missing figures, and meals over 4000 kcal", () => {
    expect(dishes.map((d) => d.name)).toEqual([
      "Bacon, Cheese, Egg & Tomato Breakfast Bun",
      "Classic Steers Burger",
      "Big Bacon King Steer Burger",
      "Half Flame-Grilled Chicken",
      "Bar One Milkshake",
      "Famous Hand-Cut Chips",
      "Mini Loaf",
    ]);
  });

  it("refuses a page without the menu data", () => {
    expect(() =>
      steersDishes("<html><body>Down for maintenance</body></html>"),
    ).toThrow(OfficialMenuError);
    expect(() =>
      steersDishes(
        '<script id="__NEXT_DATA__" type="application/json">{not json</script>',
      ),
    ).toThrow(OfficialMenuError);
    expect(() => steersDishes(steersPage(null))).toThrow(OfficialMenuError);
  });
});

describe("isNandos", () => {
  it("is Nando's typed any way, with or without an area", () => {
    for (const typed of [
      "Nando's",
      "nandos",
      "NANDOS",
      "Nando\u2019s Rosebank",
      "nando's sandton",
    ]) {
      expect(isNandos(typed)).toBe(true);
    }
  });

  it("is not another name that starts the same", () => {
    for (const typed of ["Nandoz", "Fernandos", "Steers"]) {
      expect(isNandos(typed)).toBe(false);
    }
  });
});

describe("nandosDishes", () => {
  const dishes = nandosDishes(NANDOS_BODY);
  const byName = new Map(dishes.map((d) => [d.name, d]));

  it("turns the kJ per 100 g into one serving, in kcal", () => {
    // 160 g of 861 kJ, 27.7 g protein and 10.5 g fat per 100 g.
    expect(byName.get("1/4 Chicken (on its own)")).toEqual({
      name: "1/4 Chicken (on its own)",
      type: "main",
      figure: { kcal: 329.3, proteinG: 44.3, carbsG: 0, fatG: 16.8, fibreG: 0.3 },
    });
    expect(byName.get("PERinaise Dip")?.figure.kcal).toBe(139.4);
  });

  it('scales the fibre to the serving and reads "<0.2" as 0.2', () => {
    expect(byName.get("1/4 Chicken (on its own)")?.figure.fibreG).toBe(0.3);
    expect(byName.get("Spicy Rice (Single)")?.figure.fibreG).toBe(2.8);
    expect(byName.get("PERinaise Dip")?.figure.fibreG).toBeNull();
  });

  it('reads "<" for fibre only, so no dish joins the menu because of it', () => {
    const body = nandosBody();
    const chicken = body.data.menu.productDefinitions.find(
      (d) => d.id === "quarter",
    )!;
    chicken.nutritionalComponents = (
      chicken.nutritionalComponents as { destinationId: string }[]
    ).map((c) => (c.destinationId === CARBS ? { ...c, weight: "<0.2" } : c));
    expect(nandosDishes(body).map((d) => d.name)).not.toContain(
      "1/4 Chicken (on its own)",
    );
  });

  it("takes the serving from the energy per serving when no serving size is given", () => {
    // 2487 kJ a serving at 829 kJ per 100 g is 300 g.
    expect(
      byName.get("Roasted Corn & Red Pepper Boujee Bowl with Halloumi")?.figure,
    ).toEqual({
      kcal: 594.4,
      proteinG: 20.1,
      carbsG: 51,
      fatG: 31.5,
      fibreG: null,
    });
  });

  it("types each dish by its section, a section inside another by the outer one", () => {
    expect(byName.get("Chicken Caesar Salad")?.type).toBe("main");
    expect(byName.get("Chicken Burger (on its own)")?.type).toBe("main");
    expect(byName.get("Spicy Rice (Single)")?.type).toBe("side");
    expect(byName.get("PERinaise Dip")?.type).toBe("side");
    expect(byName.get("Bar.One Shake")?.type).toBe("dessert");
  });

  it("leaves out combos, the kids' menu, sauce bottles, repeats, figures that disagree, and items without a serving", () => {
    expect(dishes.map((d) => d.name)).toEqual([
      "Chicken Caesar Salad",
      "Roasted Corn & Red Pepper Boujee Bowl with Halloumi",
      "1/4 Chicken (on its own)",
      "Chicken Burger (on its own)",
      "Spicy Rice (Single)",
      "PERinaise Dip",
      "Bar.One Shake",
    ]);
  });

  it("refuses an answer in another shape, or one without sections", () => {
    expect(() => nandosDishes({ status: "error" })).toThrow(OfficialMenuError);
    expect(() =>
      nandosDishes({ data: { menu: { products: "nope" } } }),
    ).toThrow(OfficialMenuError);
    expect(nandosDishes(nandosBody(false))).toEqual([]);
  });
});

describe("isRomans", () => {
  it("is Roman's Pizza typed any way, with or without an area", () => {
    for (const typed of [
      "Roman's Pizza",
      "Romans",
      "romans pizza",
      "ROMAN\u2019S PIZZA Sandton",
      "Romans Rosebank",
    ]) {
      expect(isRomans(typed)).toBe(true);
    }
  });

  it("is not another name that starts the same", () => {
    for (const typed of [
      "Roman",
      "Romano's",
      "Romanos Pizza",
      "Pizza Romans",
    ]) {
      expect(isRomans(typed)).toBe(false);
    }
  });
});

describe("romansDishes", () => {
  const dishes = romansDishes();

  it("has every pizza Romans still sells from its 2022 guide, in three sizes on two bases", () => {
    expect(dishes).toHaveLength(132);
    expect(new Set(dishes.map((d) => normaliseName(d.name))).size).toBe(132);
    expect(dishes.every((d) => d.type === "main")).toBe(true);
    expect(
      dishes
        .filter((d) => d.name.startsWith("Classic Cheese "))
        .map((d) => d.name),
    ).toEqual([
      "Classic Cheese (Small, Traditional base)",
      "Classic Cheese (Medium, Traditional base)",
      "Classic Cheese (Large, Traditional base)",
      "Classic Cheese (Small, Pan base)",
      "Classic Cheese (Medium, Pan base)",
      "Classic Cheese (Large, Pan base)",
    ]);
  });

  it("turns the published kJ per pizza into kcal and keeps the macros as published", () => {
    const figureOf = (name: string) =>
      dishes.find((d) => d.name === name)?.figure;
    expect(figureOf("Classic Cheese (Small, Traditional base)")).toEqual({
      kcal: 488.8,
      proteinG: 28,
      carbsG: 50.4,
      fatG: 19.4,
      fibreG: null,
    });
    expect(figureOf("Sweet Chilli Chicken (Large, Pan base)")).toEqual({
      kcal: 2226.8,
      proteinG: 128,
      carbsG: 241,
      fatG: 83.6,
      fibreG: null,
    });
  });

  it("gives no pizza a fibre figure", () => {
    expect(dishes.every((d) => d.figure.fibreG === null)).toBe(true);
  });

  it("holds only figures whose macros agree with their energy", () => {
    expect(dishes.every((d) => macrosAgree(d.figure))).toBe(true);
  });

  it("leaves out the pizzas no store sells any more", () => {
    for (const gone of [
      "Greek (Olives)",
      "Vegetarian",
      "Bolognaise",
      "Supreme",
      "Quattro",
    ]) {
      expect(dishes.some((d) => d.name.startsWith(`${gone} (`))).toBe(false);
    }
  });
});

describe("readOfficialMenu", () => {
  const signal = () => new AbortController().signal;

  it("asks nothing for another restaurant", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await readOfficialMenu("Ocean Basket", signal())).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reads Burger King's published menu", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json(BODY));
    const menu = await readOfficialMenu("Burger King Rosebank", signal());
    expect(menu?.restaurant).toBe("Burger King");
    expect(menu?.sourceUrl).toBe(BURGER_KING_SOURCE);
    expect(menu?.dishes).toHaveLength(8);
    const url = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(url.hostname).toBe("czqk28jt.apicdn.sanity.io");
    expect(url.pathname).toContain("/data/query/prod_bk_za");
    expect(url.searchParams.get("query")).toContain(
      "6327c22b-5eb4-439c-9d51-04b74c32ec14",
    );
  });

  it("fails when the answer is an error or holds no dishes", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("down", { status: 503 }),
    );
    await expect(readOfficialMenu("Burger King", signal())).rejects.toThrow(
      OfficialMenuError,
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ result: { sections: [] } }),
    );
    await expect(readOfficialMenu("Burger King", signal())).rejects.toThrow(
      OfficialMenuError,
    );
  });

  it("fails when the request does", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new TypeError("fetch failed"),
    );
    await expect(readOfficialMenu("Burger King", signal())).rejects.toThrow(
      OfficialMenuError,
    );
  });
  it("reads Steers' published nutritional guide", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(STEERS_PAGE));
    const menu = await readOfficialMenu("Steers Rosebank", signal());
    expect(menu?.restaurant).toBe("Steers");
    expect(menu?.sourceUrl).toBe(STEERS_SOURCE);
    expect(menu?.dishes).toHaveLength(7);
    expect(String(fetchSpy.mock.calls[0][0])).toBe(
      "https://steers.co.za/nutritional-guide/",
    );
  });

  it("fails when Steers' page is an error or holds no dishes", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("down", { status: 503 }),
    );
    await expect(readOfficialMenu("Steers", signal())).rejects.toThrow(
      OfficialMenuError,
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(steersPage({ RealBurgers: [] })),
    );
    await expect(readOfficialMenu("Steers", signal())).rejects.toThrow(
      OfficialMenuError,
    );
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new TypeError("fetch failed"),
    );
    await expect(readOfficialMenu("Steers", signal())).rejects.toThrow(
      OfficialMenuError,
    );
  });
  it("reads Roman's Pizza's 2022 guide without asking anything", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const menu = await readOfficialMenu("Roman's Pizza Sandton", signal());
    expect(menu?.restaurant).toBe("Roman's Pizza");
    expect(menu?.sourceUrl).toBe(ROMANS_SOURCE);
    expect(menu?.dishes).toHaveLength(132);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reads the menu Nando's ordering site uses", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json(NANDOS_BODY));
    const menu = await readOfficialMenu("Nando's Rosebank", signal());
    expect(menu?.restaurant).toBe("Nando's");
    expect(menu?.sourceUrl).toBe(NANDOS_SOURCE);
    expect(menu?.dishes).toHaveLength(7);
    expect(String(fetchSpy.mock.calls[0][0])).toBe(NANDOS_MENU_URL);
  });

  it("fails when Nando's menu is an error or holds no dishes", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("down", { status: 503 }),
    );
    await expect(readOfficialMenu("Nandos", signal())).rejects.toThrow(
      OfficialMenuError,
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json(nandosBody(false)),
    );
    await expect(readOfficialMenu("Nandos", signal())).rejects.toThrow(
      OfficialMenuError,
    );
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new TypeError("fetch failed"),
    );
    await expect(readOfficialMenu("Nandos", signal())).rejects.toThrow(
      OfficialMenuError,
    );
  });
});
