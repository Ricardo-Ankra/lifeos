import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { dishTypeEnum, restaurant, restaurantDish, type DishType } from '@/db/schema';
import { correctedFigure, restaurantKey, type ListedFigures } from '@/domain/dish-figures';
import type { CheckedDish, CheckRow, DishView } from '@/domain/eating-out';
import { cleanFibre } from '@/domain/fibre';
import { normaliseName, type Figures } from '@/domain/nutrition';
import { NotFoundError, parseInput, ValidationError } from '../errors';
import { checkId, macro, numberIn } from '../schemas';
import {
  askTwice,
  checkRestaurantName,
  DISH_NAME_MAX,
  dishFields,
  dishView,
  ESTIMATE_MAX_KCAL,
  ESTIMATE_MIN_KCAL,
  findRestaurant,
  isFiniteIn,
  keptComesWith,
  MACRO_MAX_G,
  ownedRestaurant,
  pageFibre,
  usableEstimate,
} from './menus';
import type { RawCheck, RawFigures, RestaurantAi } from './restaurant-ai';

/** A restaurant that is saved, or one that exists only as typed. */
export type RestaurantRef = { id: string } | { name: string };
/** A saved dish, or one the owner typed that is not saved yet. */
export type DishRef = { dishId: string } | { checked: CheckedDish };
export const DISH_GONE = 'That dish is no longer on this menu. Pick it again.';

export const KCAL_MESSAGE = 'Enter calories from 1 to 4,000 kcal.';
const DISHES_MESSAGE = 'Type up to five dishes.';
const LENGTH_MESSAGE = 'Keep it to 300 characters.';
const CHECK_MAX_DISHES = 5;
const CHECK_MAX_CHARS = 300;
export const CHANGE_MAX = 80;

const ownerKcal = numberIn(ESTIMATE_MIN_KCAL, ESTIMATE_MAX_KCAL, KCAL_MESSAGE);

const typedSchema = z.object({
  kcal: ownerKcal,
  proteinG: macro('Protein').nullable(),
  carbsG: macro('Carbs').nullable(),
  fatG: macro('Fat').nullable(),
  // A page from before fibre leaves it out, which means the same as a blank box.
  fibreG: macro('Fibre').nullish().transform((g) => g ?? null),
});

/** A dish the owner typed and the check worked out, as the page sends it back. */
export const checkedSchema = z.object({
  ...dishFields,
  figure: z.object({
    kcal: ownerKcal,
    proteinG: macro('Protein'),
    carbsG: macro('Carbs'),
    fatG: macro('Fat'),
    fibreG: pageFibre,
  }),
});

type Place = { kind: 'saved'; id: string; name: string } | { kind: 'typed'; name: string };

export const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

export const dishGone = () => new ValidationError({ form: DISH_GONE });

/** The owner's saved restaurant by id or by name, or the typed name when none is saved. */
async function findPlace(db: Db, userId: string, where: RestaurantRef): Promise<Place> {
  if (!isObject(where)) throw new NotFoundError('Restaurant');
  if ('id' in where) {
    const row = await ownedRestaurant(db, userId, where.id);
    return { kind: 'saved', id: row.id, name: row.name };
  }
  const name = checkRestaurantName(where.name);
  const id = await findRestaurant(db, userId, name);
  if (id === null) return { kind: 'typed', name };
  const row = await ownedRestaurant(db, userId, id);
  return { kind: 'saved', id: row.id, name: row.name };
}

/**
 * Saves a restaurant that exists only as typed, with no menu. A race with another save finds the
 * same row, so the name given back is always the stored one.
 */
async function addRestaurant(tx: Db, userId: string, name: string, now: Date): Promise<{ id: string; name: string }> {
  const key = restaurantKey(name);
  const [row] = await tx
    .insert(restaurant)
    .values({ userId, name, normName: key, typedName: key, menuReadAt: null, lastUsedAt: now })
    .onConflictDoUpdate({ target: [restaurant.userId, restaurant.normName], set: { lastUsedAt: now } })
    .returning({ id: restaurant.id, name: restaurant.name });
  return row;
}

/**
 * Finds or creates the rows. Runs inside the caller's transaction. A typed dish whose name is
 * already on the menu gives that dish unchanged.
 */
export async function saveDish(
  tx: Db,
  userId: string,
  where: RestaurantRef,
  dish: DishRef,
  now: Date,
): Promise<{ restaurantId: string; restaurantName: string; dish: DishView }> {
  if (!isObject(dish)) throw dishGone();
  const checked = 'checked' in dish ? parseInput(checkedSchema, dish.checked) : null;
  const place = await findPlace(tx, userId, where);

  if (checked === null) {
    const dishId = z.uuid().safeParse('dishId' in dish ? dish.dishId : null);
    if (place.kind === 'typed' || !dishId.success) throw dishGone();
    const [row] = await tx
      .select()
      .from(restaurantDish)
      .where(and(eq(restaurantDish.id, dishId.data), eq(restaurantDish.restaurantId, place.id)));
    if (!row) throw dishGone();
    return { restaurantId: place.id, restaurantName: place.name, dish: dishView(row) };
  }

  const stored = place.kind === 'saved' ? place : await addRestaurant(tx, userId, place.name, now);
  const restaurantId = stored.id;
  const normName = normaliseName(checked.name);
  const [added] = await tx
    .insert(restaurantDish)
    .values({
      restaurantId,
      name: checked.name,
      normName,
      comesWith: checked.comesWith,
      type: checked.type,
      ...checked.figure,
      basis: 'estimate',
      addedByOwner: true,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: [restaurantDish.restaurantId, restaurantDish.normName] })
    .returning();
  const [row] = added
    ? [added]
    : await tx
        .select()
        .from(restaurantDish)
        .where(and(eq(restaurantDish.restaurantId, restaurantId), eq(restaurantDish.normName, normName)));
  return { restaurantId, restaurantName: stored.name, dish: dishView(row) };
}

/**
 * The owner's own figure for a dish, saving the dish first when it was only typed. `typed.kcal`
 * is already in kcal; a blank macro or fibre is the old one scaled to the new energy.
 */
export async function correctDish(
  db: Db,
  userId: string,
  where: RestaurantRef,
  dish: DishRef,
  typed: ListedFigures,
  now: Date,
): Promise<{ restaurantId: string; dishId: string }> {
  const figures: ListedFigures = parseInput(typedSchema, typed);
  return db.transaction(async (tx) => {
    const saved = await saveDish(tx, userId, where, dish, now);
    const figure = correctedFigure(saved.dish.figure, figures);
    await tx
      .update(restaurantDish)
      .set({ ...figure, basis: 'owner', rejectedKcal: null, updatedAt: now })
      .where(eq(restaurantDish.id, saved.dish.id));
    return { restaurantId: saved.restaurantId, dishId: saved.dish.id };
  });
}

export async function setDishHidden(db: Db, userId: string, dishId: string, hidden: boolean): Promise<void> {
  checkId(dishId, 'Dish');
  if (typeof hidden !== 'boolean') throw new ValidationError({ hidden: 'Choose whether to hide the dish.' });
  const owned = db.select({ id: restaurant.id }).from(restaurant).where(eq(restaurant.userId, userId));
  const [row] = await db
    .update(restaurantDish)
    .set({ hidden })
    .where(and(eq(restaurantDish.id, dishId), inArray(restaurantDish.restaurantId, owned)))
    .returning({ id: restaurantDish.id });
  if (!row) throw new NotFoundError('Dish');
}

/** The typed dishes: split on commas and new lines, trimmed, blanks dropped, one to five of them. */
function typedDishes(text: unknown): string[] {
  if (typeof text !== 'string') throw new ValidationError({ text: DISHES_MESSAGE });
  if (text.trim().length > CHECK_MAX_CHARS) throw new ValidationError({ text: LENGTH_MESSAGE });
  const dishes = text
    .split(/[,\r\n]/)
    .map((d) => d.trim())
    .filter((d) => d !== '');
  if (dishes.length === 0 || dishes.length > CHECK_MAX_DISHES) throw new ValidationError({ text: DISHES_MESSAGE });
  return dishes;
}

/** The AI's name when usable, else the typed text. Null when neither could be saved as a dish. */
function checkedName(name: string | null, typed: string): string | null {
  const trimmed = name?.trim() ?? '';
  if (normaliseName(trimmed) !== '' && trimmed.length <= DISH_NAME_MAX) return trimmed;
  const fallback = typed.slice(0, DISH_NAME_MAX).trim();
  return normaliseName(fallback) === '' ? null : fallback;
}

function checkedType(type: string | null): DishType {
  const lower = type?.trim().toLowerCase();
  return dishTypeEnum.enumValues.find((t) => t === lower) ?? 'main';
}

/**
 * What a lighter way saves. The AI often gives the change to the dish, so energy and macros all below
 * zero read as savings. Fibre may still go up, as with salad for chips; `lighterWay` drops that figure.
 */
function asSavings(raw: RawFigures): RawFigures {
  const { kcal, proteinG, carbsG, fatG, fibreG } = raw;
  const isChange = (kcal ?? 0) < 0 && [proteinG, carbsG, fatG].every((n) => (n ?? 0) <= 0);
  if (!isChange) return raw;
  const size = (n: number | null) => (n === null ? null : 0 - n);
  return { kcal: size(kcal), proteinG: size(proteinG), carbsG: size(carbsG), fatG: size(fatG), fibreG: size(fibreG) };
}

/** A lighter way to order, kept only with a short change and usable figures. A blank macro saves nothing; blank fibre is not known. */
function lighterWay(answer: RawCheck['lighter']): CheckRow['lighter'] {
  if (!answer) return null;
  const raw = { ...asSavings(answer), change: answer.change };
  const change = raw.change?.trim() ?? '';
  if (change === '' || change.length > CHANGE_MAX) return null;
  if (!isFiniteIn(raw.kcal, ESTIMATE_MIN_KCAL, ESTIMATE_MAX_KCAL)) return null;
  const [proteinG, carbsG, fatG] = [raw.proteinG, raw.carbsG, raw.fatG].map((n) => n ?? 0);
  if (![proteinG, carbsG, fatG].every((n) => isFiniteIn(n, 0, MACRO_MAX_G))) return null;
  const saves: Figures = { kcal: raw.kcal, proteinG, carbsG, fatG, fibreG: cleanFibre(raw.fibreG, MACRO_MAX_G) };
  return { change, saves };
}

type SavedDish = typeof restaurantDish.$inferSelect;

/**
 * The saved dish an answer points at: by its ref, else the one named exactly like the AI's name,
 * then like the typed text. A dish saved under that name is the one logging would use.
 */
function matchedDish(entry: RawCheck, typed: string, saved: SavedDish[]): SavedDish | null {
  const ref = entry.savedRef;
  if (ref !== null && Number.isInteger(ref) && ref >= 0 && ref < saved.length) return saved[ref];
  for (const name of [entry.name ?? '', typed]) {
    const key = normaliseName(name);
    const found = key === '' ? undefined : saved.find((d) => d.normName === key);
    if (found) return found;
  }
  return null;
}

/** A row for one typed dish: the saved dish it matches, else the AI's own estimate when usable. */
function checkRow(entry: RawCheck, typed: string, saved: SavedDish[]): CheckRow | null {
  const lighter = lighterWay(entry.lighter);
  const match = matchedDish(entry, typed, saved);
  if (match !== null) {
    const { id, name, comesWith, type, figure } = dishView(match);
    return { dishId: id, dish: { name, comesWith, type, figure }, lighter };
  }
  const figure = usableEstimate(entry);
  const name = checkedName(entry.name, typed);
  if (figure === null || name === null) return null;
  return {
    dishId: null,
    dish: {
      name,
      comesWith: keptComesWith(entry.comesWith),
      type: checkedType(entry.type),
      figure,
    },
    lighter,
  };
}

/**
 * Checks up to five typed dishes in one AI request against the saved menu, hidden dishes
 * included. The AI sees names and what comes with them, never a figure. Writes nothing.
 */
export async function checkDishes(
  db: Db,
  userId: string,
  ai: RestaurantAi,
  where: RestaurantRef,
  text: string,
  signal: AbortSignal,
): Promise<{ rows: CheckRow[]; missed: string[] }> {
  const typed = typedDishes(text);
  const place = await findPlace(db, userId, where);
  const saved =
    place.kind === 'saved'
      ? await db
          .select()
          .from(restaurantDish)
          .where(eq(restaurantDish.restaurantId, place.id))
          .orderBy(asc(restaurantDish.createdAt), asc(restaurantDish.name))
      : [];
  const input = {
    restaurant: place.name,
    typed: typed.map((t, key) => ({ key, text: t })),
    saved: saved.map((d, ref) => ({ ref, name: d.name, comesWith: d.comesWith })),
  };
  const entries = await askTwice(() => ai.check(input, signal));

  const byKey = new Map<number, RawCheck>();
  for (const entry of entries) {
    if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  }
  const rows: CheckRow[] = [];
  const missed: string[] = [];
  typed.forEach((t, key) => {
    const entry = byKey.get(key);
    const row = entry ? checkRow(entry, t, saved) : null;
    if (row) rows.push(row);
    else missed.push(t);
  });
  return { rows, missed };
}
