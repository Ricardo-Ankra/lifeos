import { z } from "zod";
import type { DishType } from "@/db/schema";
import { macrosAgree, restaurantKey } from "@/domain/dish-figures";
import { cleanFibre } from "@/domain/fibre";
import { normaliseName, type Figures } from "@/domain/nutrition";
import { ROMANS_GUIDE } from "./romans-guide";

export type OfficialDish = { name: string; type: DishType; figure: Figures };
export type OfficialMenu = {
  restaurant: string;
  sourceUrl: string;
  dishes: OfficialDish[];
};

/** A chain's own published menu for what was typed, or null when the chain has no reader. */
export type OfficialMenuReader = (
  typed: string,
  signal: AbortSignal,
) => Promise<OfficialMenu | null>;

/** The chain's menu could not be read. The search takes over. */
export class OfficialMenuError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "OfficialMenuError";
  }
}

export const BURGER_KING_SOURCE =
  "https://www.burgerking.co.za/nutrition-explorer";
export const STEERS_SOURCE = "https://steers.co.za/nutritional-guide/";
export const NANDOS_SOURCE = "https://www.nandos.co.za/eat/order/menu";
/** Roman's Pizza's 2022 guide, as archived from its old site, which no longer serves it. */
export const ROMANS_SOURCE =
  "https://web.archive.org/web/20231208065128/https://cdn.romanspizza.co.za/documents/nutritional_analysis.zip";
/** The menu Nando's South Africa's ordering site reads, before a store is chosen. */
export const NANDOS_MENU_URL =
  "https://api.nandos.co.za/api/v2/pack/menu/default";

/**
 * Burger King South Africa's website reads its menu from a public Sanity store. The Nutrition
 * Explorer page shows the menu below, with each item's figures as Burger King publishes them.
 */
const BURGER_KING_QUERY_URL =
  "https://czqk28jt.apicdn.sanity.io/v2021-10-21/data/query/prod_bk_za";
const BURGER_KING_MENU_ID = "6327c22b-5eb4-439c-9d51-04b74c32ec14";
const BURGER_KING_QUERY = `*[_id == "${BURGER_KING_MENU_ID}"][0]{"sections": options[]->{"name": name.en, "entries": options[]->{"name": name.en, nutrition, "chosen": options[default == true][0].option->{"name": name.en, nutrition}}}}`;

const KJ_PER_KCAL = 4.184;
/** How far two energies a chain gives for one item may differ before neither is trusted. */
const KJ_TOLERANCE = 0.03;
const MAX_SERVING_G = 3000;

const MIN_KCAL = 1;
const MAX_KCAL = 4000;
const MAX_MACRO_G = 1000;
const MAX_NAME = 120;
/** Burger King publishes a 0 for some dishes it has no fibre figure for, such as a burger on a bun. */
const MAX_CARBS_WITHOUT_FIBRE_G = 20;

/** "Burger King", in any case or spacing, with or without an area after it. */
export function isBurgerKing(typed: string): boolean {
  const key = restaurantKey(typed);
  return key === "burger king" || key.startsWith("burger king ");
}

const nutritionSchema = z
  .object({
    calories: z.number().nullish(),
    proteins: z.number().nullish(),
    carbohydrates: z.number().nullish(),
    fat: z.number().nullish(),
    fiber: z.unknown().optional(),
  })
  .nullish();

const itemSchema = z.object({
  name: z.string().nullish(),
  nutrition: nutritionSchema,
});

const bodySchema = z.object({
  result: z.object({
    sections: z.array(
      z.object({
        name: z.string().nullish(),
        entries: z
          .array(itemSchema.extend({ chosen: itemSchema.nullish() }).nullable())
          .nullish(),
      }),
    ),
  }),
});

type Item = z.infer<typeof itemSchema>;

const inRange = (
  n: number | null | undefined,
  min: number,
  max: number,
): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;

/**
 * Every figure, in range, or null. A published fibre of 0 on a main or side with more than 20 g
 * of carbs is a mistake, so it counts as not known; drinks and desserts keep theirs.
 */
function figureOf(item: Item, type: DishType): Figures | null {
  const n = item.nutrition;
  if (!n) return null;
  const falseZero =
    n.fiber === 0 &&
    (type === "main" || type === "side") &&
    (n.carbohydrates ?? 0) > MAX_CARBS_WITHOUT_FIBRE_G;
  return wholeFigure(
    n.calories ?? null,
    n.proteins ?? null,
    n.carbohydrates ?? null,
    n.fat ?? null,
    falseZero ? null : n.fiber,
  );
}

/** Without markup, trade marks, emoji variation marks or extra spaces. */
function cleanName(name: string): string {
  return name
    .replace(/<[^>]*>/g, "")
    .replace(/[®™©\uFE0F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The figure only when every value is in range. Fibre never refuses a dish: out of range is not known. */
function wholeFigure(
  kcal: number | null,
  proteinG: number | null,
  carbsG: number | null,
  fatG: number | null,
  fibreG: unknown = null,
): Figures | null {
  if (!inRange(kcal, MIN_KCAL, MAX_KCAL)) return null;
  if (
    !inRange(proteinG, 0, MAX_MACRO_G) ||
    !inRange(carbsG, 0, MAX_MACRO_G) ||
    !inRange(fatG, 0, MAX_MACRO_G)
  )
    return null;
  return {
    kcal,
    proteinG,
    carbsG,
    fatG,
    fibreG: cleanFibre(fibreG, MAX_MACRO_G),
  };
}

/** The dish type a section's items have, or null for the kids' menu, which is left out. */
function sectionType(section: string): DishType | null {
  const name = section.toLowerCase();
  if (/\b(jr|junior|kids?)\b/.test(name)) return null;
  if (/beverage|drink/.test(name)) return "drink";
  if (/dessert/.test(name)) return "dessert";
  if (/\bsides?\b/.test(name)) return "side";
  return "main";
}

/**
 * The dishes in Burger King's answer. An item that comes in sizes is its default size, named as
 * Burger King names that size. Items without every figure, such as combos, are left out, and an
 * item in two sections is kept in the first.
 */
export function burgerKingDishes(body: unknown): OfficialDish[] {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success)
    throw new OfficialMenuError("Burger King gave a menu in another shape.");
  const seen = new Set<string>();
  const dishes: OfficialDish[] = [];
  for (const section of parsed.data.result.sections) {
    const type = sectionType(section.name ?? "");
    if (type === null) continue;
    for (const entry of section.entries ?? []) {
      if (!entry) continue;
      const item = entry.chosen ?? entry;
      const name = cleanName(item.name ?? "");
      const figure = figureOf(item, type);
      const key = normaliseName(name);
      if (
        figure === null ||
        key === "" ||
        name.length > MAX_NAME ||
        seen.has(key)
      )
        continue;
      seen.add(key);
      dishes.push({ name, type, figure });
    }
  }
  return dishes;
}

/** "Steers", in any case, with or without an area after it. */
export function isSteers(typed: string): boolean {
  const key = restaurantKey(typed);
  return key === "steers" || key.startsWith("steers ");
}

const steersValue = z.union([z.string(), z.number()]).nullish();

const steersItemSchema = z.object({
  name: z.string().nullish(),
  h1copy: z.string().nullish(),
  kJ: z.array(steersValue).nullish(),
  nutritional: z
    .array(
      z
        .object({
          energy: steersValue,
          protein: steersValue,
          carb: steersValue,
          fat: steersValue,
        })
        .nullable(),
    )
    .nullish(),
});

const steersDataSchema = z.object({
  props: z.object({ pageProps: z.record(z.string(), z.unknown()) }),
});

const NEXT_DATA =
  /<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/;

/** A published number, or null for a blank or a dash. */
function steersNumber(value: z.infer<typeof steersValue>): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = value?.trim() ?? "";
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : null;
}

/** The dish type of a section of Steers' guide, such as "RealSides", or null for a kids' section. */
function steersSectionType(section: string): DishType | null {
  const name = section.toLowerCase();
  if (/kid|junior/.test(name)) return null;
  if (/drink|beverage/.test(name)) return "drink";
  if (/treat|dessert/.test(name)) return "dessert";
  if (/side/.test(name)) return "side";
  return "main";
}

/**
 * The item's figure as Steers publishes it, in kJ turned into kcal, or null. Steers' guide has
 * mistakes: an item whose own kJ disagrees with its nutrition block carries another item's
 * block, and one whose macros are far from its energy cannot be right either way.
 */
function steersFigure(
  item: z.infer<typeof steersItemSchema>,
): Figures | null {
  const block = item.nutritional?.[0];
  if (!block) return null;
  const kJ = steersNumber(block.energy);
  if (kJ === null) return null;
  const ownKJ = steersNumber(item.kJ?.[0]);
  if (ownKJ !== null && Math.abs(ownKJ - kJ) > KJ_TOLERANCE * kJ) return null;
  const kcal = Math.round((kJ / KJ_PER_KCAL) * 10) / 10;
  const figure = wholeFigure(
    kcal,
    steersNumber(block.protein),
    steersNumber(block.carb),
    steersNumber(block.fat),
  );
  return figure !== null && macrosAgree(figure) ? figure : null;
}

/**
 * The dishes in Steers' nutritional guide page, from the menu data the page carries. Items
 * without every figure, or with figures that disagree, are left out, and an item listed twice
 * is kept the first time.
 */
export function steersDishes(html: string): OfficialDish[] {
  const script = NEXT_DATA.exec(html)?.[1];
  if (script === undefined)
    throw new OfficialMenuError("Steers' guide page held no menu data.");
  let data: unknown;
  try {
    data = JSON.parse(script);
  } catch (err) {
    throw new OfficialMenuError("Steers' menu data could not be read.", {
      cause: err,
    });
  }
  const parsed = steersDataSchema.safeParse(data);
  if (!parsed.success)
    throw new OfficialMenuError("Steers gave a menu in another shape.");
  const seen = new Set<string>();
  const dishes: OfficialDish[] = [];
  for (const [section, items] of Object.entries(parsed.data.props.pageProps)) {
    const type = steersSectionType(section);
    if (type === null || !Array.isArray(items)) continue;
    for (const raw of items) {
      const item = steersItemSchema.safeParse(raw);
      if (!item.success) continue;
      const name = cleanName(item.data.h1copy || item.data.name || "");
      const figure = steersFigure(item.data);
      const key = normaliseName(name);
      if (
        figure === null ||
        key === "" ||
        name.length > MAX_NAME ||
        seen.has(key)
      )
        continue;
      seen.add(key);
      dishes.push({ name, type, figure });
    }
  }
  return dishes;
}

async function readSteers(signal: AbortSignal): Promise<OfficialMenu> {
  let html: string;
  try {
    const response = await fetch(STEERS_SOURCE, {
      signal,
      headers: { accept: "text/html" },
    });
    if (!response.ok)
      throw new OfficialMenuError(
        `Steers' guide page answered ${response.status}.`,
      );
    html = await response.text();
  } catch (err) {
    if (err instanceof OfficialMenuError) throw err;
    throw new OfficialMenuError("Steers' guide page could not be reached.", {
      cause: err,
    });
  }
  const dishes = steersDishes(html);
  if (dishes.length === 0)
    throw new OfficialMenuError("Steers' guide held no dishes.");
  return { restaurant: "Steers", sourceUrl: STEERS_SOURCE, dishes };
}

/** "Nando's", in any case or spelling of the apostrophe, with or without an area after it. */
export function isNandos(typed: string): boolean {
  const key = restaurantKey(typed);
  return key === "nandos" || key.startsWith("nandos ");
}

const nandosValue = z.union([z.string(), z.number()]).nullish();
const nandosLink = z.object({
  destinationType: z.string(),
  destinationId: z.string(),
  displayOrder: z.number().nullish(),
});

const nandosBodySchema = z.object({
  data: z.object({
    menu: z.object({
      products: z.array(
        z.object({
          productDefinitionId: z.string(),
          productType: z.string().nullish(),
        }),
      ),
      productDefinitions: z.array(
        z.object({
          id: z.string(),
          name: z.string().nullish(),
          servingSize: z.number().nullish(),
          nutritionalComponents: z
            .array(
              z.object({
                destinationId: z.string(),
                weight: nandosValue,
                perServingWeight: nandosValue,
              }),
            )
            .nullish(),
        }),
      ),
      nutritionalComponents: z.array(
        z.object({ id: z.string(), name: z.string().nullish() }),
      ),
      rootCategories: z.array(nandosLink),
      categories: z.array(
        z.object({
          id: z.string(),
          name: z.string().nullish(),
          children: z.array(nandosLink).nullish(),
        }),
      ),
    }),
  }),
});

type NandosMenu = z.infer<typeof nandosBodySchema>["data"]["menu"];
type NandosItem = NandosMenu["productDefinitions"][number];

const NANDOS_PARTS = {
  energy: "energy",
  protein: "protein",
  carbs: "glycaemic carbohydrate",
  fat: "total fat",
  fibre: "dietary fibre",
} as const;

function nandosNumber(value: z.infer<typeof nandosValue>): number | null {
  const n =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
}

/** Fibre per 100 g. "<0.2" is read as 0.2; no other figure is read that way. */
function nandosFibre(value: z.infer<typeof nandosValue>): number | null {
  const text = typeof value === "string" ? value.replace(/^\s*</, "") : value;
  return cleanFibre(nandosNumber(text));
}

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/**
 * One serving of the item. Nando's gives energy in kJ per 100 g, though its unit says calories,
 * and protein, carbs and fat in grams per 100 g, with the serving's weight or its energy. An item
 * is left out when a figure is missing, when its macros weigh more than the 100 g they are in,
 * when its two energies disagree, or when its macros are far from its energy. Missing fibre leaves
 * no dish out.
 */
function nandosFigure(
  item: NandosItem,
  partIds: Record<keyof typeof NANDOS_PARTS, string | undefined>,
): Figures | null {
  const parts = new Map(
    (item.nutritionalComponents ?? []).map((c) => [c.destinationId, c]),
  );
  const per100 = (id: string | undefined) =>
    id === undefined ? null : nandosNumber(parts.get(id)?.weight);
  const kJ = per100(partIds.energy);
  const protein = per100(partIds.protein);
  const carbs = per100(partIds.carbs);
  const fat = per100(partIds.fat);
  if (
    kJ === null ||
    kJ === 0 ||
    protein === null ||
    carbs === null ||
    fat === null
  )
    return null;
  if (protein + carbs + fat > 100) return null;
  const servingKJ =
    partIds.energy === undefined
      ? null
      : nandosNumber(parts.get(partIds.energy)?.perServingWeight);
  const size = item.servingSize ?? null;
  if (
    size !== null &&
    servingKJ !== null &&
    Math.abs((kJ * size) / 100 - servingKJ) > KJ_TOLERANCE * servingKJ
  )
    return null;
  const grams = size ?? (servingKJ === null ? null : (servingKJ / kJ) * 100);
  if (grams === null || !(grams > 0 && grams <= MAX_SERVING_G)) return null;
  const share = grams / 100;
  const fibre =
    partIds.fibre === undefined
      ? null
      : nandosFibre(parts.get(partIds.fibre)?.weight);
  const figure = wholeFigure(
    oneDecimal((kJ * share) / KJ_PER_KCAL),
    oneDecimal(protein * share),
    oneDecimal(carbs * share),
    oneDecimal(fat * share),
    fibre === null ? null : oneDecimal(fibre * share),
  );
  return figure !== null && macrosAgree(figure) ? figure : null;
}

/**
 * The dish type of a top-level section of Nando's menu, or null for one left out: the kids'
 * menu, and the popular and promotion sections that repeat dishes from the others.
 */
function nandosSectionType(section: string): DishType | null {
  const name = section.toLowerCase();
  if (/nandino|kid|junior|popular|promo|featured/.test(name)) return null;
  if (/drink|beverage/.test(name)) return "drink";
  if (/treat|dessert/.test(name)) return "dessert";
  if (/side|extra/.test(name)) return "side";
  return "main";
}

/** A section of bottles or tubs sold to take home, such as "125g Nando's Sauces". */
const RETAIL_SECTION = /^\s*\d+(?:\.\d+)?\s*(?:g|kg|ml|l)\b/i;

/**
 * The dishes on the menu Nando's ordering site reads, in its order. Only items sold on their own
 * are kept: combos reuse their main's figures for the whole meal.
 */
export function nandosDishes(body: unknown): OfficialDish[] {
  const parsed = nandosBodySchema.safeParse(body);
  if (!parsed.success)
    throw new OfficialMenuError("Nando's gave a menu in another shape.");
  const menu = parsed.data.data.menu;
  const partIds = Object.fromEntries(
    Object.entries(NANDOS_PARTS).map(([part, name]) => [
      part,
      menu.nutritionalComponents.find(
        (c) => c.name?.trim().toLowerCase() === name,
      )?.id,
    ]),
  ) as Record<keyof typeof NANDOS_PARTS, string | undefined>;
  const soldAlone = new Set(
    menu.products
      .filter((p) => p.productType === "SIMPLE")
      .map((p) => p.productDefinitionId),
  );
  const items = new Map(menu.productDefinitions.map((d) => [d.id, d]));
  const categories = new Map(menu.categories.map((c) => [c.id, c]));

  const seen = new Set<string>();
  const dishes: OfficialDish[] = [];
  const walk = (categoryId: string, type: DishType, visited: Set<string>) => {
    const section = categories.get(categoryId);
    if (
      !section ||
      visited.has(categoryId) ||
      RETAIL_SECTION.test(section.name ?? "")
    )
      return;
    visited.add(categoryId);
    const children = [...(section.children ?? [])].sort(
      (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0),
    );
    for (const child of children) {
      if (child.destinationType === "CATEGORY_DEFINITION") {
        walk(child.destinationId, type, visited);
        continue;
      }
      if (
        child.destinationType !== "PRODUCT_DEFINITION" ||
        !soldAlone.has(child.destinationId)
      )
        continue;
      const item = items.get(child.destinationId);
      if (!item) continue;
      const name = cleanName(item.name ?? "");
      const key = normaliseName(name);
      if (key === "" || name.length > MAX_NAME || seen.has(key)) continue;
      const figure = nandosFigure(item, partIds);
      if (figure === null) continue;
      seen.add(key);
      dishes.push({ name, type, figure });
    }
  };
  for (const root of menu.rootCategories) {
    if (root.destinationType !== "CATEGORY_DEFINITION") continue;
    const type = nandosSectionType(
      categories.get(root.destinationId)?.name ?? "",
    );
    if (type !== null) walk(root.destinationId, type, new Set());
  }
  return dishes;
}

async function readNandos(signal: AbortSignal): Promise<OfficialMenu> {
  let body: unknown;
  try {
    const response = await fetch(NANDOS_MENU_URL, {
      signal,
      headers: { accept: "application/json" },
    });
    if (!response.ok)
      throw new OfficialMenuError(`Nando's menu answered ${response.status}.`);
    body = await response.json();
  } catch (err) {
    if (err instanceof OfficialMenuError) throw err;
    throw new OfficialMenuError("Nando's menu could not be reached.", {
      cause: err,
    });
  }
  const dishes = nandosDishes(body);
  if (dishes.length === 0)
    throw new OfficialMenuError("Nando's menu held no dishes.");
  return { restaurant: "Nando's", sourceUrl: NANDOS_SOURCE, dishes };
}

/** "Roman's Pizza" or "Romans", in any case or spelling of the apostrophe, with or without an area after it. */
export function isRomans(typed: string): boolean {
  const key = restaurantKey(typed);
  return key === "romans" || key.startsWith("romans ");
}

/**
 * Every pizza in Roman's 2022 guide that is still sold, one dish per size and base, with the
 * published kJ turned into kcal. A row whose macros disagree with its energy is left out.
 */
export function romansDishes(): OfficialDish[] {
  return ROMANS_GUIDE.flatMap(([pizza, rows]) =>
    rows.flatMap(([size, base, kJ, proteinG, carbsG, fatG]) => {
      const figure = wholeFigure(
        oneDecimal(kJ / KJ_PER_KCAL),
        proteinG,
        carbsG,
        fatG,
      );
      if (figure === null || !macrosAgree(figure)) return [];
      return [
        {
          name: `${pizza} (${size}, ${base} base)`,
          type: "main" as const,
          figure,
        },
      ];
    }),
  );
}

async function readBurgerKing(signal: AbortSignal): Promise<OfficialMenu> {
  const url = new URL(BURGER_KING_QUERY_URL);
  url.searchParams.set("query", BURGER_KING_QUERY);
  let body: unknown;
  try {
    const response = await fetch(url, {
      signal,
      headers: { accept: "application/json" },
    });
    if (!response.ok)
      throw new OfficialMenuError(
        `Burger King's menu answered ${response.status}.`,
      );
    body = await response.json();
  } catch (err) {
    if (err instanceof OfficialMenuError) throw err;
    throw new OfficialMenuError("Burger King's menu could not be reached.", {
      cause: err,
    });
  }
  const dishes = burgerKingDishes(body);
  if (dishes.length === 0)
    throw new OfficialMenuError("Burger King's menu held no dishes.");
  return { restaurant: "Burger King", sourceUrl: BURGER_KING_SOURCE, dishes };
}

/** No chain's menu: what tests and the fake AI use, so they never read a live site. */
export const noOfficialMenu: OfficialMenuReader = async () => null;

/** The chain's own menu, for Burger King, Steers and Nando's. */
export const readOfficialMenu: OfficialMenuReader = async (typed, signal) => {
  if (isBurgerKing(typed)) return readBurgerKing(signal);
  if (isSteers(typed)) return readSteers(signal);
  if (isNandos(typed)) return readNandos(signal);
  if (isRomans(typed))
    return {
      restaurant: "Roman's Pizza",
      sourceUrl: ROMANS_SOURCE,
      dishes: romansDishes(),
    };
  return null;
};
