import { afterEach, describe, expect, it, vi } from 'vitest';

const workOut = vi.fn();
const logTyped = vi.fn();
const applyLabel = vi.fn();

/** Shaped like Drizzle's query error: its message carries the query's parameters, owner text included. */
function dbError(ownerText: string): Error {
  const err = new Error(`Failed query: insert into "food_log" values ($1)\nparams: ${ownerText}`, {
    cause: Object.assign(new Error('connection lost'), { code: '08006' }),
  });
  err.name = 'DrizzleQueryError';
  return err;
}

vi.mock('@/auth/session', () => ({ requireOwner: async () => ({ userId: 'u1' }) }));
vi.mock('@/db/client', () => ({ getDb: () => ({}) }));
vi.mock('@/server/meal-services', () => ({ getMealServices: () => ({}) }));
vi.mock('@/server/work-out', () => ({ workOut: (...args: unknown[]) => workOut(...args) }));
vi.mock('@/server/food-log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/food-log')>()),
  logTyped: (...args: unknown[]) => logTyped(...args),
}));
vi.mock('@/server/ingredients', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/ingredients')>()),
  applyLabel: (...args: unknown[]) => applyLabel(...args),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { labelTypedLineAction, logTypedAction, workOutTypedAction } from './actions';

afterEach(() => vi.restoreAllMocks());

describe('typed food actions on an unexpected error', () => {
  it('workOutTypedAction returns the try-again message and logs only the error name and code', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    workOut.mockRejectedValueOnce(dbError('2 egg secret meal'));
    const result = await workOutTypedAction('2 egg secret meal');
    expect(result).toEqual({ error: "Couldn't work that out right now. Your text is kept, so try again in a moment." });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toBe('Working out typed food failed: DrizzleQueryError (08006)');
  });

  it('logTypedAction returns a form error instead of throwing, and logs no owner text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logTyped.mockRejectedValueOnce(dbError('2 egg secret meal'));
    const result = await logTypedAction({ text: '2 egg secret meal', lines: [] });
    expect(result.errors).toEqual({ form: "Couldn't do that right now. Try again in a moment." });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).not.toContain('secret meal');
  });

  it('a typed line fix logs no owner text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    applyLabel.mockRejectedValueOnce(dbError('secret sauce'));
    const result = await labelTypedLineAction(
      { ingredientId: null, name: 'secret sauce', state: 'na' },
      { value: 100, unit: 'kcal', proteinG: 1, carbsG: 1, fatG: 1 },
    );
    expect(result).toEqual({ errors: { form: "Couldn't do that right now. Try again in a moment." } });
    expect(String(log.mock.calls[0][0])).toBe('Typed line fix failed: DrizzleQueryError (08006)');
  });
});
