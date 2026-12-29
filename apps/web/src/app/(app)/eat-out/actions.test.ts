import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { RestaurantAiBusyError, RestaurantAiUnavailableError } from '@/server/eat-out/restaurant-ai';

const lookupMenu = vi.fn();
const refreshMenu = vi.fn();
const logDish = vi.fn();
const checkDishes = vi.fn();
const correctDish = vi.fn();
const setDishHidden = vi.fn();
const revalidatePath = vi.fn();
const officialReader = async () => null;

vi.mock('@/auth/session', () => ({ requireOwner: async () => ({ userId: 'u1' }) }));
vi.mock('@/db/client', () => ({ getDb: () => ({}) }));
vi.mock('@/server/eat-out/services', () => ({ getRestaurantAi: () => ({}), getOfficialMenuReader: () => officialReader }));
vi.mock('@/server/eat-out/menus', () => ({
  lookupMenu: (...args: unknown[]) => lookupMenu(...args),
  refreshMenu: (...args: unknown[]) => refreshMenu(...args),
  acceptMenu: vi.fn(),
}));
vi.mock('@/server/eat-out/log-dish', () => ({ logDish: (...args: unknown[]) => logDish(...args) }));
vi.mock('@/server/eat-out/dishes', () => ({
  checkDishes: (...args: unknown[]) => checkDishes(...args),
  correctDish: (...args: unknown[]) => correctDish(...args),
  setDishHidden: (...args: unknown[]) => setDishHidden(...args),
  DISH_GONE: 'That dish is no longer on this menu. Pick it again.',
  isObject: (value: unknown) => typeof value === 'object' && value !== null,
  KCAL_MESSAGE: 'Enter calories from 1 to 4,000 kcal.',
}));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import {
  checkDishesAction,
  correctDishAction,
  findMenuAction,
  logDishAction,
  refreshMenuAction,
  setDishHiddenAction,
} from './actions';

afterEach(() => {
  vi.restoreAllMocks();
  lookupMenu.mockReset();
  refreshMenu.mockReset();
  logDish.mockReset();
  checkDishes.mockReset();
  correctDish.mockReset();
  setDishHidden.mockReset();
  revalidatePath.mockReset();
});

describe('eating out actions', () => {
  it('pass one abort signal and one time to the lookup, and refresh the screens once a menu is saved', async () => {
    lookupMenu.mockResolvedValueOnce({ status: 'ready', restaurantId: 'r1' });
    expect(await findMenuAction('steers')).toEqual({ status: 'ready', restaurantId: 'r1' });
    const [, userId, , name, signal, now, reader] = lookupMenu.mock.calls[0];
    expect(userId).toBe('u1');
    expect(name).toBe('steers');
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(now).toBeInstanceOf(Date);
    expect(reader).toBe(officialReader);
    expect(revalidatePath).toHaveBeenCalledWith('/eat-out');
  });

  it("refresh a restaurant with the chains' own menus as the lookup has them", async () => {
    refreshMenu.mockResolvedValueOnce({ status: 'ready', restaurantId: 'r1' });
    expect(await refreshMenuAction('r1')).toEqual({ status: 'ready', restaurantId: 'r1' });
    const [, userId, , restaurantId, , , reader] = refreshMenu.mock.calls[0];
    expect(userId).toBe('u1');
    expect(restaurantId).toBe('r1');
    expect(reader).toBe(officialReader);
  });

  it('leave the screens alone when nothing was saved', async () => {
    lookupMenu.mockResolvedValueOnce({ status: 'none', name: 'nomenu cafe' });
    expect(await findMenuAction('nomenu cafe')).toEqual({ status: 'none', name: 'nomenu cafe' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('say the free AI is busy, or down', async () => {
    lookupMenu.mockRejectedValueOnce(new RestaurantAiBusyError());
    expect(await findMenuAction('busy bistro')).toEqual({
      status: 'error',
      error: 'The free AI is at its limit. Try again in a minute.',
    });
    refreshMenu.mockRejectedValueOnce(new RestaurantAiUnavailableError());
    expect(await refreshMenuAction('r1')).toEqual({
      status: 'error',
      error: "Couldn't look that up right now. Try again in a moment.",
    });
  });

  it('give the first field message of a refusal', async () => {
    lookupMenu.mockRejectedValueOnce(new ValidationError({ restaurant: 'Enter a restaurant name.' }));
    expect(await findMenuAction('')).toEqual({ status: 'error', error: 'Enter a restaurant name.' });
    logDish.mockRejectedValueOnce(new ValidationError({ form: 'Your plan changed. Check it and try again.' }));
    expect(await logDishAction({ where: { id: 'r1' }, dish: { dishId: 'd1' }, lighter: null, replacing: [] })).toEqual({
      error: 'Your plan changed. Check it and try again.',
    });
  });

  it('log anything else by its name only and say something went wrong', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new Error('Failed query: params: secret steak house');
    err.name = 'DrizzleQueryError';
    logDish.mockRejectedValueOnce(err);
    expect(await logDishAction({ where: { name: 'secret steak house' }, dish: { dishId: 'd1' }, lighter: null, replacing: [] })).toEqual({
      error: SOMETHING_WRONG,
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).not.toContain('secret');
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('refresh the screens after logging', async () => {
    logDish.mockResolvedValueOnce({ logId: 'l1' });
    expect(await logDishAction({ where: { id: 'r1' }, dish: { dishId: 'd1' }, lighter: null, replacing: [] })).toEqual({});
    expect(revalidatePath).toHaveBeenCalledWith('/today');
  });

  it('check typed dishes under one abort signal and say when the free AI is busy', async () => {
    const answer = { rows: [], missed: ['mystery dish'] };
    checkDishes.mockResolvedValueOnce(answer);
    expect(await checkDishesAction({ id: 'r1' }, 'mystery dish')).toEqual(answer);
    const [, userId, , where, text, signal] = checkDishes.mock.calls[0];
    expect(userId).toBe('u1');
    expect(where).toEqual({ id: 'r1' });
    expect(text).toBe('mystery dish');
    expect(signal).toBeInstanceOf(AbortSignal);

    checkDishes.mockRejectedValueOnce(new RestaurantAiBusyError());
    expect(await checkDishesAction({ name: 'busy bistro' }, 'ribs')).toEqual({
      error: 'The free AI is at its limit. Try again in a minute.',
    });
    checkDishes.mockRejectedValueOnce(new ValidationError({ text: 'Type up to five dishes.' }));
    expect(await checkDishesAction({ id: 'r1' }, '')).toEqual({ error: 'Type up to five dishes.' });
  });

  it('correct a figure typed in kJ as kcal, with blank macros left to be scaled', async () => {
    correctDish.mockResolvedValueOnce({ restaurantId: 'r1', dishId: 'd1' });
    expect(await correctDishAction({ id: 'r1' }, { dishId: 'd1' }, { value: 4184, unit: 'kj', proteinG: 30 })).toEqual({
      restaurantId: 'r1',
      dishId: 'd1',
    });
    const [, userId, where, dish, typed, now] = correctDish.mock.calls[0];
    expect(userId).toBe('u1');
    expect(where).toEqual({ id: 'r1' });
    expect(dish).toEqual({ dishId: 'd1' });
    expect(typed.kcal).toBeCloseTo(1000);
    expect(typed).toMatchObject({ proteinG: 30, carbsG: null, fatG: null });
    expect(now).toBeInstanceOf(Date);
    expect(revalidatePath).toHaveBeenCalledWith('/eat-out');
  });

  it('pass a typed fibre figure on, and a blank one to be scaled', async () => {
    correctDish.mockResolvedValue({ restaurantId: 'r1', dishId: 'd1' });
    await correctDishAction({ id: 'r1' }, { dishId: 'd1' }, { value: 900, unit: 'kcal', fibreG: 7.5 });
    await correctDishAction({ id: 'r1' }, { dishId: 'd1' }, { value: 900, unit: 'kcal' });
    expect(correctDish.mock.calls.map((c) => c[4].fibreG)).toEqual([7.5, null]);
  });

  it('pass a kcal figure on unchanged and show a refusal in the form', async () => {
    correctDish.mockRejectedValueOnce(new ValidationError({ kcal: 'Enter calories from 1 to 4,000 kcal.' }));
    expect(await correctDishAction({ name: 'Corner Bistro' }, { dishId: 'd1' }, { value: 9000, unit: 'kcal' })).toEqual({
      error: 'Enter calories from 1 to 4,000 kcal.',
    });
    expect(correctDish.mock.calls[0][4]).toEqual({ kcal: 9000, proteinG: null, carbsG: null, fatG: null, fibreG: null });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('refuse a figure that is not one, without saving', async () => {
    for (const typed of [null, 'nine hundred', { value: 900, unit: 'stone' }]) {
      expect(await correctDishAction({ id: 'r1' }, { dishId: 'd1' }, typed as never)).toEqual({
        error: 'Enter calories from 1 to 4,000 kcal.',
      });
    }
    expect(correctDish).not.toHaveBeenCalled();
  });

  it('hide a dish, and say when it has gone from the menu', async () => {
    setDishHidden.mockResolvedValueOnce(undefined);
    expect(await setDishHiddenAction('d1', true)).toEqual({});
    expect(setDishHidden.mock.calls[0].slice(1)).toEqual(['u1', 'd1', true]);
    expect(revalidatePath).toHaveBeenCalledWith('/eat-out');

    revalidatePath.mockReset();
    setDishHidden.mockRejectedValueOnce(new NotFoundError('Dish'));
    expect(await setDishHiddenAction('d2', false)).toEqual({
      error: 'That dish is no longer on this menu. Pick it again.',
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
