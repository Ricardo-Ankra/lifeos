import { z } from 'zod';
import type { Db } from '@/db/client';
import { foodLog } from '@/db/schema';
import { logDayFor } from '@/domain/dates';
import { dishNote, lighterFigure } from '@/domain/dish-figures';
import type { Nutrition } from '@/domain/nutrition';
import { NotFoundError, parseInput, ValidationError } from '../errors';
import { oneDecimal } from '../food-log';
import { replacePlanItems } from '../plan-log';
import { numberIn } from '../schemas';
import { CHANGE_MAX, checkedSchema, DISH_GONE, saveDish, type DishRef, type RestaurantRef } from './dishes';
import {
  checkRestaurantName,
  ESTIMATE_MAX_KCAL,
  ESTIMATE_MIN_KCAL,
  MACRO_MAX_G,
  ownedRestaurant,
  touchRestaurant,
} from './menus';

type Lighter = { change: string; saves: Nutrition };
export type LogDishInput = { where: RestaurantRef; dish: DishRef; lighter: Lighter | null; replacing: string[] };

const LOG_NAME_MAX = 200;

const grams = numberIn(0, MACRO_MAX_G, DISH_GONE);
const lighterSchema = z
  .object({
    change: z.string({ error: DISH_GONE }).trim().min(1, DISH_GONE).max(CHANGE_MAX, DISH_GONE),
    saves: z.object({
      kcal: numberIn(ESTIMATE_MIN_KCAL, ESTIMATE_MAX_KCAL, DISH_GONE),
      proteinG: grams,
      carbsG: grams,
      fatG: grams,
    }),
  })
  .nullable();

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;
const dishGone = () => new ValidationError({ form: DISH_GONE });

/** The restaurant's name for a dish that is logged without being saved: the saved name, else as typed. */
async function placeName(tx: Db, userId: string, where: RestaurantRef): Promise<string> {
  if (!isObject(where)) throw new NotFoundError('Restaurant');
  if ('id' in where) return (await ownedRestaurant(tx, userId, where.id)).name;
  return checkRestaurantName(where.name);
}

type Entry = { name: string; figure: Nutrition; note: string; restaurantId: string | null };

/** The lighter version: its own figure, always noted as estimated. */
function lighterEntry(name: string, figure: Nutrition, restaurantName: string, lighter: Lighter) {
  const less = lighterFigure(figure, lighter.saves);
  if (less === null) throw dishGone();
  return {
    name: `${name}, ${lighter.change}`.slice(0, LOG_NAME_MAX),
    figure: less,
    note: dishNote(restaurantName, 'estimate', null),
  };
}

/**
 * What goes in the log. A typed dish logged only as its lighter version saves nothing, so it
 * comes back with no restaurant to touch.
 */
async function entryFor(tx: Db, userId: string, input: LogDishInput, lighter: Lighter | null, now: Date): Promise<Entry> {
  const { dish } = input;
  if (lighter && isObject(dish) && 'checked' in dish) {
    const checked = parseInput(checkedSchema, dish.checked);
    const restaurantName = await placeName(tx, userId, input.where);
    return { ...lighterEntry(checked.name, checked.figure, restaurantName, lighter), restaurantId: null };
  }
  const saved = await saveDish(tx, userId, input.where, dish, now);
  const { name, figure, basis, sourceUrl } = saved.dish;
  const logged = lighter
    ? lighterEntry(name, figure, saved.restaurantName, lighter)
    : { name, figure, note: dishNote(saved.restaurantName, basis, sourceUrl) };
  return { ...logged, restaurantId: saved.restaurantId };
}

/**
 * Logs a restaurant dish for the current log day, in place of `replacing` when given. One
 * transaction: the dish is saved or found, the planned meals are replaced, the entry is written
 * and the restaurant counts as used. Any failure leaves everything as it was.
 */
export async function logDish(db: Db, userId: string, input: LogDishInput, now: Date): Promise<{ logId: string }> {
  if (!isObject(input)) throw dishGone();
  const parsed = lighterSchema.safeParse(input.lighter ?? null);
  if (!parsed.success) throw dishGone();
  const lighter = parsed.data;
  const day = logDayFor(now);

  return db.transaction(async (tx) => {
    const entry = await entryFor(tx, userId, input, lighter, now);
    await replacePlanItems(tx, userId, input.replacing, day);
    const { kcal, proteinG, carbsG, fatG } = entry.figure;
    const [row] = await tx
      .insert(foodLog)
      .values({
        userId,
        day,
        loggedAt: now,
        source: 'cheat',
        name: entry.name,
        kcal,
        proteinG,
        carbsG,
        fatG,
        enteredUnit: 'kcal',
        enteredValue: oneDecimal(kcal),
        isEstimate: true,
        sourceNote: entry.note,
      })
      .returning({ id: foodLog.id });
    if (entry.restaurantId !== null) await touchRestaurant(tx, userId, entry.restaurantId, now);
    return { logId: row.id };
  });
}
