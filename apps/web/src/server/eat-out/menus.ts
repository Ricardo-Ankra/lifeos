import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { dishTypeEnum, restaurant, restaurantDish, type DishType } from '@/db/schema';
import { localDay } from '@/domain/dates';
import {
  extraWordsFound,
  restaurantKey,
  safeSourceUrl,
  sameRestaurant,
  settleMenu,
  type ListedFigures,
} from '@/domain/dish-figures';
import type { DishView, RestaurantView } from '@/domain/eating-out';
import { rankSources, untrustedFigures } from '@/domain/menu-sources';
import { kjToKcal } from '@/domain/energy';
import { cleanFibre } from '@/domain/fibre';
import { normaliseName, type Figures } from '@/domain/nutrition';
import { describeError, NotFoundError, parseInput, ValidationError } from '../errors';
import { checkId } from '../schemas';
import { noOfficialMenu, type OfficialMenu, type OfficialMenuReader } from './official-menus';
import {
  MalformedAnswerError,
  RestaurantAiUnavailableError,
  type NamedDish,
  type RawDish,
  type RawFigures,
  type RestaurantAi,
  type SearchResult,
} from './restaurant-ai';

export type ReadDish = NamedDish & { type: DishType; listed: ListedFigures | null; sourceUrl: string | null };
export type MenuDraft = { typed: string; foundName: string; dishes: ReadDish[] };
export type LookupResult =
  | { status: 'ready'; restaurantId: string }
  | { status: 'confirm'; draft: MenuDraft }
  | { status: 'none'; name: string };

const NAME_MIN = 2;
const NAME_MAX = 80;
const MAX_DISHES = 15;
export const DISH_NAME_MAX = 120;
export const COMES_WITH_MAX = 200;
const SOURCE_URL_MAX = 2048;
const SECTION_LABEL_MIN = 3;
export const ESTIMATE_MIN_KCAL = 1;
export const ESTIMATE_MAX_KCAL = 4000;
export const MACRO_MAX_G = 1000;
const RECENT_COUNT = 6;
const NAME_MESSAGE = 'Enter a restaurant name.';
const DISH_TYPES: readonly string[] = dishTypeEnum.enumValues;

type RestaurantRow = typeof restaurant.$inferSelect;

function nameProblem(name: string): boolean {
  return name.length < NAME_MIN || name.length > NAME_MAX || restaurantKey(name) === '';
}

/** The restaurant text, trimmed: 2 to 80 characters with at least one letter or digit. */
export function checkRestaurantName(name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (nameProblem(trimmed)) throw new ValidationError({ restaurant: NAME_MESSAGE });
  return trimmed;
}

/** Asks once more after a malformed answer. A second one means the AI cannot be used right now. */
export async function askTwice<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (err) {
    if (!(err instanceof MalformedAnswerError)) throw err;
  }
  try {
    return await ask();
  } catch (err) {
    if (err instanceof MalformedAnswerError) throw new RestaurantAiUnavailableError(undefined, { cause: err });
    throw err;
  }
}

/**
 * A saved restaurant by its name, then by what was typed to find it last time, newest use first.
 * Failing both, one whose saved name starts what was typed, as whole words, so a chain typed with
 * another area opens its saved menu: the longest saved name wins, then the newest use.
 */
export async function findRestaurant(db: Db, userId: string, name: string): Promise<string | null> {
  const key = restaurantKey(name);
  if (key === '') return null;
  const [byName] = await db
    .select({ id: restaurant.id })
    .from(restaurant)
    .where(and(eq(restaurant.userId, userId), eq(restaurant.normName, key)));
  if (byName) return byName.id;
  const [byTyped] = await db
    .select({ id: restaurant.id })
    .from(restaurant)
    .where(and(eq(restaurant.userId, userId), eq(restaurant.typedName, key)))
    .orderBy(desc(restaurant.lastUsedAt))
    .limit(1);
  if (byTyped) return byTyped.id;
  const saved = await db
    .select({ id: restaurant.id, normName: restaurant.normName, lastUsedAt: restaurant.lastUsedAt })
    .from(restaurant)
    .where(eq(restaurant.userId, userId));
  const [byStart] = saved
    .filter((r) => r.normName !== '' && key.startsWith(`${r.normName} `))
    .sort((a, b) => b.normName.length - a.normName.length || b.lastUsedAt.getTime() - a.lastUsedAt.getTime());
  return byStart?.id ?? null;
}

export async function ownedRestaurant(db: Db, userId: string, id: string): Promise<RestaurantRow> {
  checkId(id, 'Restaurant');
  const [row] = await db
    .select()
    .from(restaurant)
    .where(and(eq(restaurant.id, id), eq(restaurant.userId, userId)));
  if (!row) throw new NotFoundError('Restaurant');
  return row;
}

export const isFiniteIn = (n: number | null, min: number, max: number): n is number =>
  n !== null && Number.isFinite(n) && n >= min && n <= max;

function listedMacro(n: number | null): number | null {
  return isFiniteIn(n, 0, MACRO_MAX_G) ? n : null;
}

function listedFigures(raw: RawDish): ListedFigures | null {
  if (raw.energyUnit === null || raw.energy === null || !Number.isFinite(raw.energy) || raw.energy <= 0) return null;
  return {
    kcal: raw.energyUnit === 'kJ' ? kjToKcal(raw.energy) : raw.energy,
    proteinG: listedMacro(raw.proteinG),
    carbsG: listedMacro(raw.carbsG),
    fatG: listedMacro(raw.fatG),
    fibreG: cleanFibre(raw.fibreG, MACRO_MAX_G),
  };
}

function sourceOf(source: number | null, results: SearchResult[]): string | null {
  if (source === null || !Number.isInteger(source) || source < 0 || source >= results.length) return null;
  const url = results[source].url;
  return url.length > SOURCE_URL_MAX ? null : safeSourceUrl(url);
}

/** What comes with a dish, trimmed; null when blank or over 200 characters. */
export function keptComesWith(raw: string | null): string | null {
  const comesWith = raw?.trim() ?? '';
  return comesWith === '' || comesWith.length > COMES_WITH_MAX ? null : comesWith;
}

function labelKey(comesWith: string): string {
  return comesWith.toLowerCase().replace(/\s+/g, ' ');
}

/**
 * A "comes with" shared by three or more dishes that have menu figures is a section label,
 * such as "Burger & Chips" on every burger, not what each figure includes. It is dropped from
 * those dishes so their estimates do not count a side the figures may leave out.
 */
function dropSectionLabels(dishes: ReadDish[]): ReadDish[] {
  const counts = new Map<string, number>();
  for (const d of dishes) {
    if (d.listed !== null && d.comesWith !== null) {
      const key = labelKey(d.comesWith);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return dishes.map((d) =>
    d.listed !== null && d.comesWith !== null && (counts.get(labelKey(d.comesWith)) ?? 0) >= SECTION_LABEL_MIN
      ? { ...d, comesWith: null }
      : d,
  );
}

/** The menu's figure for a dish, unless it was read from a price list or an uploaded document. */
function trustedFigures(raw: RawDish, results: SearchResult[]): ListedFigures | null {
  const source = raw.source !== null && Number.isInteger(raw.source) ? results[raw.source] : undefined;
  return source !== undefined && untrustedFigures(source) ? null : listedFigures(raw);
}

/** The dishes worth keeping from a read: named, typed, not repeated, at most 15, without section labels. */
function readDishes(raw: RawDish[], results: SearchResult[]): ReadDish[] {
  const seen = new Set<string>();
  const dishes: ReadDish[] = [];
  for (const d of raw) {
    if (dishes.length === MAX_DISHES) break;
    const name = d.name?.trim() ?? '';
    const type = d.type?.trim().toLowerCase() ?? '';
    const key = normaliseName(name);
    if (key === '' || name.length > DISH_NAME_MAX || !DISH_TYPES.includes(type) || seen.has(key)) continue;
    seen.add(key);
    dishes.push({
      name,
      comesWith: keptComesWith(d.comesWith),
      type: type as DishType,
      listed: trustedFigures(d, results),
      sourceUrl: sourceOf(d.source, results),
    });
  }
  return dropSectionLabels(dishes);
}

type Menu = { kind: 'none' } | { kind: 'read'; foundName: string; dishes: ReadDish[]; resultsText: string };

/**
 * Search and read, with no write. The results are read in ranked order, most trusted first.
 * No results, no usable name or no dishes left is no menu.
 */
async function searchAndRead(ai: RestaurantAi, query: string, signal: AbortSignal): Promise<Menu> {
  const results = rankSources(query, await askTwice(() => ai.search(query, signal)));
  if (results.length === 0) return { kind: 'none' };
  const read = await askTwice(() => ai.readMenu(query, results, signal));
  const foundName = read.restaurant?.trim() ?? '';
  const dishes = readDishes(read.dishes, results);
  if (nameProblem(foundName) || dishes.length === 0) return { kind: 'none' };
  const resultsText = results.map((r) => `${r.url} ${r.title} ${r.text}`).join(' ');
  return { kind: 'read', foundName, dishes, resultsText };
}

/** The found name holds no word that was not typed, and every other word typed is in the results. */
function nameAgrees(menu: { foundName: string; resultsText: string }, typed: string, typedWords: string[]): boolean {
  return sameRestaurant(menu.foundName, typedWords) && extraWordsFound(menu.foundName, typed, menu.resultsText);
}

export function usableEstimate(e: RawFigures): Figures | null {
  const { kcal, proteinG, carbsG, fatG } = e;
  if (!isFiniteIn(kcal, ESTIMATE_MIN_KCAL, ESTIMATE_MAX_KCAL)) return null;
  if (!isFiniteIn(proteinG, 0, MACRO_MAX_G) || !isFiniteIn(carbsG, 0, MACRO_MAX_G) || !isFiniteIn(fatG, 0, MACRO_MAX_G)) {
    return null;
  }
  return { kcal, proteinG, carbsG, fatG, fibreG: cleanFibre(e.fibreG, MACRO_MAX_G) };
}

/**
 * Blind estimates for the dishes, keyed by their index. A dish with no usable estimate is
 * dropped; when none is left the answer counts as malformed, so only this request is asked again.
 */
async function estimateDishes(
  ai: RestaurantAi,
  restaurantName: string,
  dishes: ReadDish[],
  signal: AbortSignal,
): Promise<(ReadDish & { estimate: Figures })[]> {
  const asked = dishes.map((d, key) => ({ key, name: d.name, comesWith: d.comesWith }));
  return askTwice(async () => {
    const entries = await ai.estimate(restaurantName, asked, signal);
    const byKey = new Map<number, Figures>();
    for (const entry of entries) {
      const estimate = usableEstimate(entry);
      if (estimate && !byKey.has(entry.key)) byKey.set(entry.key, estimate);
    }
    const kept = dishes.flatMap((d, key) => {
      const estimate = byKey.get(key);
      return estimate ? [{ ...d, estimate }] : [];
    });
    if (kept.length === 0) throw new MalformedAnswerError();
    return kept;
  });
}

type SaveTarget = { kind: 'existing'; id: string } | { kind: 'new'; name: string; typedName: string };

/** A dish as it is saved: its figure and where the figure came from. */
type DishRow = {
  name: string;
  comesWith: string | null;
  type: DishType;
  figure: Figures;
  basis: 'menu' | 'estimate';
  rejectedKcal: number | null;
  sourceUrl: string | null;
};

/**
 * One transaction: insert the restaurant or update it on its unique name, drop the dishes the
 * owner has not touched, and add the new ones, skipping names that are still there.
 */
async function saveMenu(
  db: Db,
  userId: string,
  target: SaveTarget,
  dishes: DishRow[],
  now: Date,
): Promise<string> {
  return db.transaction(async (tx) => {
    let restaurantId: string;
    if (target.kind === 'existing') {
      const [row] = await tx
        .update(restaurant)
        .set({ menuReadAt: now, lastUsedAt: now })
        .where(and(eq(restaurant.id, target.id), eq(restaurant.userId, userId)))
        .returning({ id: restaurant.id });
      if (!row) throw new NotFoundError('Restaurant');
      restaurantId = row.id;
    } else {
      const [row] = await tx
        .insert(restaurant)
        .values({
          userId,
          name: target.name,
          normName: restaurantKey(target.name),
          typedName: target.typedName,
          menuReadAt: now,
          lastUsedAt: now,
        })
        .onConflictDoUpdate({
          target: [restaurant.userId, restaurant.normName],
          set: { name: target.name, typedName: target.typedName, menuReadAt: now, lastUsedAt: now },
        })
        .returning({ id: restaurant.id });
      restaurantId = row.id;
    }
    await tx
      .delete(restaurantDish)
      .where(
        and(
          eq(restaurantDish.restaurantId, restaurantId),
          ne(restaurantDish.basis, 'owner'),
          eq(restaurantDish.hidden, false),
          eq(restaurantDish.addedByOwner, false),
        ),
      );
    await tx
      .insert(restaurantDish)
      .values(
        dishes.map((d) => ({
          restaurantId,
          name: d.name,
          normName: normaliseName(d.name),
          comesWith: d.comesWith,
          type: d.type,
          ...d.figure,
          basis: d.basis,
          rejectedKcal: d.rejectedKcal,
          sourceUrl: d.sourceUrl,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .onConflictDoNothing({ target: [restaurantDish.restaurantId, restaurantDish.normName] });
    return restaurantId;
  });
}

async function estimateAndSave(
  db: Db,
  userId: string,
  ai: RestaurantAi,
  restaurantName: string,
  target: SaveTarget,
  dishes: ReadDish[],
  signal: AbortSignal,
  now: Date,
): Promise<LookupResult> {
  const estimated = await estimateDishes(ai, restaurantName, dishes, signal);
  const settled = settleMenu(estimated.map((d) => ({ listed: d.listed, estimate: d.estimate })));
  const rows = estimated.map((d, i): DishRow => ({
    name: d.name,
    comesWith: d.comesWith,
    type: d.type,
    sourceUrl: d.sourceUrl,
    ...settled[i],
  }));
  return { status: 'ready', restaurantId: await saveMenu(db, userId, target, rows, now) };
}

/**
 * The chain's own published menu, or null when the chain has no reader. A menu that cannot be
 * read is null too, so the search takes over.
 */
async function officialMenu(read: OfficialMenuReader, name: string, signal: AbortSignal): Promise<OfficialMenu | null> {
  try {
    return await read(name, signal);
  } catch (err) {
    console.error(`official menu failed: ${describeError(err)}`);
    return null;
  }
}

/** Every dish of a chain's own menu, with its figure as published. No AI is asked. */
async function saveOfficial(
  db: Db,
  userId: string,
  target: SaveTarget,
  menu: OfficialMenu,
  now: Date,
): Promise<LookupResult> {
  const rows = menu.dishes.map(
    (d): DishRow => ({
      name: d.name,
      comesWith: null,
      type: d.type,
      figure: d.figure,
      basis: 'menu',
      rejectedKcal: null,
      sourceUrl: menu.sourceUrl,
    }),
  );
  return { status: 'ready', restaurantId: await saveMenu(db, userId, target, rows, now) };
}

/**
 * Opens a saved restaurant without asking the AI, even one with no menu. Otherwise a chain with
 * its own published menu, such as Burger King or Steers, is read from it by `readOfficial`.
 * Anything else is searched for and read; a found name with a word that was not typed, or a
 * typed word such as an area that the results never mention, is asked about before anything is
 * saved.
 */
export async function lookupMenu(
  db: Db,
  userId: string,
  ai: RestaurantAi,
  name: string,
  signal: AbortSignal,
  now: Date,
  readOfficial: OfficialMenuReader = noOfficialMenu,
): Promise<LookupResult> {
  const typed = checkRestaurantName(name);
  const savedId = await findRestaurant(db, userId, typed);
  if (savedId !== null) {
    await touchRestaurant(db, userId, savedId, now);
    return { status: 'ready', restaurantId: savedId };
  }
  const official = await officialMenu(readOfficial, typed, signal);
  if (official !== null) {
    return saveOfficial(db, userId, { kind: 'new', name: official.restaurant, typedName: restaurantKey(typed) }, official, now);
  }
  const menu = await searchAndRead(ai, typed, signal);
  if (menu.kind === 'none') return { status: 'none', name: typed };
  const draft: MenuDraft = { typed, foundName: menu.foundName, dishes: menu.dishes };
  if (!nameAgrees(menu, typed, [typed])) return { status: 'confirm', draft };
  const target: SaveTarget = { kind: 'new', name: menu.foundName, typedName: restaurantKey(typed) };
  return estimateAndSave(db, userId, ai, menu.foundName, target, menu.dishes, signal, now);
}

const restaurantText = z
  .string({ error: NAME_MESSAGE })
  .trim()
  .refine((s) => !nameProblem(s), NAME_MESSAGE);

const draftMacro = z.number().finite().min(0).max(MACRO_MAX_G).nullable();

/** Fibre as it comes back from the page. One left out, by an older page, or out of range is not known: it never refuses a dish. */
export const pageFibre = z.unknown().optional().transform((g) => cleanFibre(g, MACRO_MAX_G));

/** A dish's name, what comes with it and its type, as they come back from the page. */
export const dishFields = {
  name: z
    .string()
    .trim()
    .max(DISH_NAME_MAX)
    .refine((name) => normaliseName(name) !== ''),
  comesWith: z.string().trim().min(1).max(COMES_WITH_MAX).nullable(),
  type: z.enum(dishTypeEnum.enumValues),
};

const draftSchema = z.object({
  typed: restaurantText,
  foundName: restaurantText,
  dishes: z
    .array(
      z.object({
        ...dishFields,
        listed: z
          .object({
            kcal: z.number().finite().positive(),
            proteinG: draftMacro,
            carbsG: draftMacro,
            fatG: draftMacro,
            fibreG: pageFibre,
          })
          .nullable(),
        sourceUrl: z
          .string()
          .max(SOURCE_URL_MAX)
          .nullable()
          .refine((url) => url === null || safeSourceUrl(url) !== null),
      }),
    )
    .min(1)
    .max(MAX_DISHES)
    .refine((dishes) => new Set(dishes.map((d) => normaliseName(d.name))).size === dishes.length),
});

/**
 * Saves a menu the owner confirmed. The draft came back from the page, so it is checked again.
 * With a restaurant it replaces that restaurant's menu and keeps its name.
 */
export async function acceptMenu(
  db: Db,
  userId: string,
  ai: RestaurantAi,
  draft: unknown,
  restaurantId: string | null,
  signal: AbortSignal,
  now: Date,
): Promise<LookupResult> {
  const checked: MenuDraft = parseInput(draftSchema, draft);
  if (restaurantId !== null) {
    const row = await ownedRestaurant(db, userId, restaurantId);
    return estimateAndSave(db, userId, ai, row.name, { kind: 'existing', id: row.id }, checked.dishes, signal, now);
  }
  const target: SaveTarget = { kind: 'new', name: checked.foundName, typedName: restaurantKey(checked.typed) };
  return estimateAndSave(db, userId, ai, checked.foundName, target, checked.dishes, signal, now);
}

/**
 * Reads the menu again and replaces it, keeping every dish the owner changed, hid or added. A
 * chain with its own published menu is read from it. Otherwise searches for what was typed when
 * it holds the whole name, so an area is kept, and asks when the results never mention that area.
 */
export async function refreshMenu(
  db: Db,
  userId: string,
  ai: RestaurantAi,
  restaurantId: string,
  signal: AbortSignal,
  now: Date,
  readOfficial: OfficialMenuReader = noOfficialMenu,
): Promise<LookupResult> {
  const row = await ownedRestaurant(db, userId, restaurantId);
  const official = await officialMenu(readOfficial, row.name, signal);
  if (official !== null) return saveOfficial(db, userId, { kind: 'existing', id: row.id }, official, now);
  const query = row.typedName !== null && sameRestaurant(row.name, [row.typedName]) ? row.typedName : row.name;
  const menu = await searchAndRead(ai, query, signal);
  if (menu.kind === 'none') return { status: 'none', name: row.name };
  const typedWords = row.typedName === null ? [row.name] : [row.typedName, row.name];
  if (!nameAgrees(menu, query, typedWords)) {
    return { status: 'confirm', draft: { typed: query, foundName: menu.foundName, dishes: menu.dishes } };
  }
  return estimateAndSave(db, userId, ai, row.name, { kind: 'existing', id: row.id }, menu.dishes, signal, now);
}

export function dishView(d: typeof restaurantDish.$inferSelect): DishView {
  return {
    id: d.id,
    name: d.name,
    comesWith: d.comesWith,
    type: d.type,
    figure: { kcal: d.kcal, proteinG: d.proteinG, carbsG: d.carbsG, fatG: d.fatG, fibreG: d.fibreG },
    basis: d.basis,
    rejectedKcal: d.rejectedKcal,
    sourceUrl: d.sourceUrl,
    hidden: d.hidden,
    addedByOwner: d.addedByOwner,
  };
}

export async function loadRestaurant(db: Db, userId: string, id: string): Promise<RestaurantView> {
  const row = await ownedRestaurant(db, userId, id);
  const dishes = await db
    .select()
    .from(restaurantDish)
    .where(eq(restaurantDish.restaurantId, row.id))
    .orderBy(asc(restaurantDish.createdAt), asc(restaurantDish.name));
  return {
    id: row.id,
    name: row.name,
    menuDay: row.menuReadAt === null ? null : localDay(row.menuReadAt),
    dishes: dishes.map(dishView),
  };
}

/** The six restaurants used most recently, newest first. */
export async function recentRestaurants(db: Db, userId: string): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: restaurant.id, name: restaurant.name })
    .from(restaurant)
    .where(eq(restaurant.userId, userId))
    .orderBy(desc(restaurant.lastUsedAt), asc(restaurant.name))
    .limit(RECENT_COUNT);
}

export async function touchRestaurant(db: Db, userId: string, id: string, now: Date): Promise<void> {
  checkId(id, 'Restaurant');
  const [row] = await db
    .update(restaurant)
    .set({ lastUsedAt: now })
    .where(and(eq(restaurant.id, id), eq(restaurant.userId, userId)))
    .returning({ id: restaurant.id });
  if (!row) throw new NotFoundError('Restaurant');
}
