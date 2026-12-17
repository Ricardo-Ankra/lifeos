import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOMETHING_WRONG, ValidationError } from '@/server/errors';
import { RestaurantAiBusyError, RestaurantAiUnavailableError } from '@/server/eat-out/restaurant-ai';

const lookupMenu = vi.fn();
const refreshMenu = vi.fn();
const logDish = vi.fn();
const revalidatePath = vi.fn();

vi.mock('@/auth/session', () => ({ requireOwner: async () => ({ userId: 'u1' }) }));
vi.mock('@/db/client', () => ({ getDb: () => ({}) }));
vi.mock('@/server/eat-out/services', () => ({ getRestaurantAi: () => ({}) }));
vi.mock('@/server/eat-out/menus', () => ({
  lookupMenu: (...args: unknown[]) => lookupMenu(...args),
  refreshMenu: (...args: unknown[]) => refreshMenu(...args),
  acceptMenu: vi.fn(),
}));
vi.mock('@/server/eat-out/log-dish', () => ({ logDish: (...args: unknown[]) => logDish(...args) }));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { findMenuAction, logDishAction, refreshMenuAction } from './actions';

afterEach(() => {
  vi.restoreAllMocks();
  lookupMenu.mockReset();
  refreshMenu.mockReset();
  logDish.mockReset();
  revalidatePath.mockReset();
});

describe('eating out actions', () => {
  it('pass one abort signal and one time to the lookup, and refresh the screens once a menu is saved', async () => {
    lookupMenu.mockResolvedValueOnce({ status: 'ready', restaurantId: 'r1' });
    expect(await findMenuAction('steers')).toEqual({ status: 'ready', restaurantId: 'r1' });
    const [, userId, , name, signal, now] = lookupMenu.mock.calls[0];
    expect(userId).toBe('u1');
    expect(name).toBe('steers');
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(now).toBeInstanceOf(Date);
    expect(revalidatePath).toHaveBeenCalledWith('/eat-out');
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
});
