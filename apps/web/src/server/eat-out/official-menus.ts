import { z } from 'zod';
import type { DishType } from '@/db/schema';
import { restaurantKey } from '@/domain/dish-figures';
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

/**
 * Burger King South Africa's website reads its menu from a public Sanity store. The Nutrition
 * Explorer page shows the menu below, with each item's figures as Burger King publishes them.
 */
const BURGER_KING_QUERY_URL = 'https://czqk28jt.apicdn.sanity.io/v2021-10-21/data/query/prod_bk_za';
const BURGER_KING_MENU_ID = '6327c22b-5eb4-439c-9d51-04b74c32ec14';
const BURGER_KING_QUERY = `*[_id == "${BURGER_KING_MENU_ID}"][0]{"sections": options[]->{"name": name.en, "entries": options[]->{"name": name.en, nutrition, "chosen": options[default == true][0].option->{"name": name.en, nutrition}}}}`;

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
  if (!n || !inRange(n.calories, MIN_KCAL, MAX_KCAL)) return null;
  if (!inRange(n.proteins, 0, MAX_MACRO_G) || !inRange(n.carbohydrates, 0, MAX_MACRO_G) || !inRange(n.fat, 0, MAX_MACRO_G)) {
    return null;
  }
  return { kcal: n.calories, proteinG: n.proteins, carbsG: n.carbohydrates, fatG: n.fat };
}

/** Without trade marks, emoji variation marks or extra spaces. */
function cleanName(name: string): string {
  return name.replace(/[®™©\uFE0F]/g, '').replace(/\s+/g, ' ').trim();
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

/** The chain's own menu: Burger King only, for now. */
export const readOfficialMenu: OfficialMenuReader = async (typed, signal) =>
  isBurgerKing(typed) ? readBurgerKing(signal) : null;
