import { z } from 'zod';
import type { DishType } from '@/db/schema';
import { macrosAgree, restaurantKey } from '@/domain/dish-figures';
import { normaliseName, type Nutrition } from '@/domain/nutrition';

export type OfficialDish = { name: string; type: DishType; figure: Nutrition };
export type OfficialMenu = { restaurant: string; sourceUrl: string; dishes: OfficialDish[] };

/** A chain's own published menu for what was typed, or null when the chain has no reader. */
export type OfficialMenuReader = (typed: string, signal: AbortSignal) => Promise<OfficialMenu | null>;

/** The chain's menu could not be read. The search takes over. */
export class OfficialMenuError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'OfficialMenuError';
  }
}

export const BURGER_KING_SOURCE = 'https://www.burgerking.co.za/nutrition-explorer';
export const STEERS_SOURCE = 'https://steers.co.za/nutritional-guide/';

/**
 * Burger King South Africa's website reads its menu from a public Sanity store. The Nutrition
 * Explorer page shows the menu below, with each item's figures as Burger King publishes them.
 */
const BURGER_KING_QUERY_URL = 'https://czqk28jt.apicdn.sanity.io/v2021-10-21/data/query/prod_bk_za';
const BURGER_KING_MENU_ID = '6327c22b-5eb4-439c-9d51-04b74c32ec14';
const BURGER_KING_QUERY = `*[_id == "${BURGER_KING_MENU_ID}"][0]{"sections": options[]->{"name": name.en, "entries": options[]->{"name": name.en, nutrition, "chosen": options[default == true][0].option->{"name": name.en, nutrition}}}}`;

const KJ_PER_KCAL = 4.184;
/** How far a Steers item's kJ may sit from its nutrition block before the block is taken for another item's. */
const KJ_TOLERANCE = 0.03;

const MIN_KCAL = 1;
const MAX_KCAL = 4000;
const MAX_MACRO_G = 1000;
const MAX_NAME = 120;

/** "Burger King", in any case or spacing, with or without an area after it. */
export function isBurgerKing(typed: string): boolean {
  const key = restaurantKey(typed);
  return key === 'burger king' || key.startsWith('burger king ');
}

const nutritionSchema = z
  .object({
    calories: z.number().nullish(),
    proteins: z.number().nullish(),
    carbohydrates: z.number().nullish(),
    fat: z.number().nullish(),
  })
  .nullish();

const itemSchema = z.object({ name: z.string().nullish(), nutrition: nutritionSchema });

const bodySchema = z.object({
  result: z.object({
    sections: z.array(
      z.object({
        name: z.string().nullish(),
        entries: z.array(itemSchema.extend({ chosen: itemSchema.nullish() }).nullable()).nullish(),
      }),
    ),
  }),
});

type Item = z.infer<typeof itemSchema>;

const inRange = (n: number | null | undefined, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

/** Every figure, in range, or null. */
function figureOf(item: Item): Nutrition | null {
  const n = item.nutrition;
  if (!n) return null;
  return wholeFigure(n.calories ?? null, n.proteins ?? null, n.carbohydrates ?? null, n.fat ?? null);
}

/** Without markup, trade marks, emoji variation marks or extra spaces. */
function cleanName(name: string): string {
  return name
    .replace(/<[^>]*>/g, '')
    .replace(/[®™©\uFE0F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The figure only when every value is in range. */
function wholeFigure(kcal: number | null, proteinG: number | null, carbsG: number | null, fatG: number | null): Nutrition | null {
  if (!inRange(kcal, MIN_KCAL, MAX_KCAL)) return null;
  if (!inRange(proteinG, 0, MAX_MACRO_G) || !inRange(carbsG, 0, MAX_MACRO_G) || !inRange(fatG, 0, MAX_MACRO_G)) return null;
  return { kcal, proteinG, carbsG, fatG };
}

/** The dish type a section's items have, or null for the kids' menu, which is left out. */
function sectionType(section: string): DishType | null {
  const name = section.toLowerCase();
  if (/\b(jr|junior|kids?)\b/.test(name)) return null;
  if (/beverage|drink/.test(name)) return 'drink';
  if (/dessert/.test(name)) return 'dessert';
  if (/\bsides?\b/.test(name)) return 'side';
  return 'main';
}

/**
 * The dishes in Burger King's answer. An item that comes in sizes is its default size, named as
 * Burger King names that size. Items without every figure, such as combos, are left out, and an
 * item in two sections is kept in the first.
 */
export function burgerKingDishes(body: unknown): OfficialDish[] {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) throw new OfficialMenuError('Burger King gave a menu in another shape.');
  const seen = new Set<string>();
  const dishes: OfficialDish[] = [];
  for (const section of parsed.data.result.sections) {
    const type = sectionType(section.name ?? '');
    if (type === null) continue;
    for (const entry of section.entries ?? []) {
      if (!entry) continue;
      const item = entry.chosen ?? entry;
      const name = cleanName(item.name ?? '');
      const figure = figureOf(item);
      const key = normaliseName(name);
      if (figure === null || key === '' || name.length > MAX_NAME || seen.has(key)) continue;
      seen.add(key);
      dishes.push({ name, type, figure });
    }
  }
  return dishes;
}

/** "Steers", in any case, with or without an area after it. */
export function isSteers(typed: string): boolean {
  const key = restaurantKey(typed);
  return key === 'steers' || key.startsWith('steers ');
}

const steersValue = z.union([z.string(), z.number()]).nullish();

const steersItemSchema = z.object({
  name: z.string().nullish(),
  h1copy: z.string().nullish(),
  kJ: z.array(steersValue).nullish(),
  nutritional: z
    .array(z.object({ energy: steersValue, protein: steersValue, carb: steersValue, fat: steersValue }).nullable())
    .nullish(),
});

const steersDataSchema = z.object({
  props: z.object({ pageProps: z.record(z.string(), z.unknown()) }),
});

const NEXT_DATA = /<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/;

/** A published number, or null for a blank or a dash. */
function steersNumber(value: z.infer<typeof steersValue>): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = value?.trim() ?? '';
  return /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : null;
}

/** The dish type of a section of Steers' guide, such as "RealSides", or null for a kids' section. */
function steersSectionType(section: string): DishType | null {
  const name = section.toLowerCase();
  if (/kid|junior/.test(name)) return null;
  if (/drink|beverage/.test(name)) return 'drink';
  if (/treat|dessert/.test(name)) return 'dessert';
  if (/side/.test(name)) return 'side';
  return 'main';
}

/**
 * The item's figure as Steers publishes it, in kJ turned into kcal, or null. Steers' guide has
 * mistakes: an item whose own kJ disagrees with its nutrition block carries another item's
 * block, and one whose macros are far from its energy cannot be right either way.
 */
function steersFigure(item: z.infer<typeof steersItemSchema>): Nutrition | null {
  const block = item.nutritional?.[0];
  if (!block) return null;
  const kJ = steersNumber(block.energy);
  if (kJ === null) return null;
  const ownKJ = steersNumber(item.kJ?.[0]);
  if (ownKJ !== null && Math.abs(ownKJ - kJ) > KJ_TOLERANCE * kJ) return null;
  const kcal = Math.round((kJ / KJ_PER_KCAL) * 10) / 10;
  const figure = wholeFigure(kcal, steersNumber(block.protein), steersNumber(block.carb), steersNumber(block.fat));
  return figure !== null && macrosAgree(figure) ? figure : null;
}

/**
 * The dishes in Steers' nutritional guide page, from the menu data the page carries. Items
 * without every figure, or with figures that disagree, are left out, and an item listed twice
 * is kept the first time.
 */
export function steersDishes(html: string): OfficialDish[] {
  const script = NEXT_DATA.exec(html)?.[1];
  if (script === undefined) throw new OfficialMenuError("Steers' guide page held no menu data.");
  let data: unknown;
  try {
    data = JSON.parse(script);
  } catch (err) {
    throw new OfficialMenuError("Steers' menu data could not be read.", { cause: err });
  }
  const parsed = steersDataSchema.safeParse(data);
  if (!parsed.success) throw new OfficialMenuError('Steers gave a menu in another shape.');
  const seen = new Set<string>();
  const dishes: OfficialDish[] = [];
  for (const [section, items] of Object.entries(parsed.data.props.pageProps)) {
    const type = steersSectionType(section);
    if (type === null || !Array.isArray(items)) continue;
    for (const raw of items) {
      const item = steersItemSchema.safeParse(raw);
      if (!item.success) continue;
      const name = cleanName(item.data.h1copy || item.data.name || '');
      const figure = steersFigure(item.data);
      const key = normaliseName(name);
      if (figure === null || key === '' || name.length > MAX_NAME || seen.has(key)) continue;
      seen.add(key);
      dishes.push({ name, type, figure });
    }
  }
  return dishes;
}

async function readSteers(signal: AbortSignal): Promise<OfficialMenu> {
  let html: string;
  try {
    const response = await fetch(STEERS_SOURCE, { signal, headers: { accept: 'text/html' } });
    if (!response.ok) throw new OfficialMenuError(`Steers' guide page answered ${response.status}.`);
    html = await response.text();
  } catch (err) {
    if (err instanceof OfficialMenuError) throw err;
    throw new OfficialMenuError("Steers' guide page could not be reached.", { cause: err });
  }
  const dishes = steersDishes(html);
  if (dishes.length === 0) throw new OfficialMenuError("Steers' guide held no dishes.");
  return { restaurant: 'Steers', sourceUrl: STEERS_SOURCE, dishes };
}

async function readBurgerKing(signal: AbortSignal): Promise<OfficialMenu> {
  const url = new URL(BURGER_KING_QUERY_URL);
  url.searchParams.set('query', BURGER_KING_QUERY);
  let body: unknown;
  try {
    const response = await fetch(url, { signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw new OfficialMenuError(`Burger King's menu answered ${response.status}.`);
    body = await response.json();
  } catch (err) {
    if (err instanceof OfficialMenuError) throw err;
    throw new OfficialMenuError("Burger King's menu could not be reached.", { cause: err });
  }
  const dishes = burgerKingDishes(body);
  if (dishes.length === 0) throw new OfficialMenuError("Burger King's menu held no dishes.");
  return { restaurant: 'Burger King', sourceUrl: BURGER_KING_SOURCE, dishes };
}

/** No chain's menu: what tests and the fake AI use, so they never read a live site. */
export const noOfficialMenu: OfficialMenuReader = async () => null;

/** The chain's own menu, for Burger King and Steers. */
export const readOfficialMenu: OfficialMenuReader = async (typed, signal) => {
  if (isBurgerKing(typed)) return readBurgerKing(signal);
  if (isSteers(typed)) return readSteers(signal);
  return null;
};
