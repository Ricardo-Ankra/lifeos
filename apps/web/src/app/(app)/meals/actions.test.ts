import { afterEach, describe, expect, it, vi } from 'vitest';

const saveRecipe = vi.fn();
const setLineGrams = vi.fn();
const requireOwner = vi.fn(async () => ({ userId: 'u1' }));

vi.mock('@/auth/session', () => ({ requireOwner: () => requireOwner() }));
vi.mock('@/db/client', () => ({ getDb: () => ({}) }));
vi.mock('@/server/meal-services', () => ({ getMealServices: () => ({}) }));
vi.mock('@/server/recipes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/recipes')>()),
  saveRecipe: (...args: unknown[]) => saveRecipe(...args),
  setLineGrams: (...args: unknown[]) => setLineGrams(...args),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

import { initialEntryState } from '@/components/entry-state';
import { saveRecipeAction, setLineGramsAction } from './actions';

afterEach(() => vi.restoreAllMocks());

/** Shaped like Drizzle's query error: its message carries the query's parameters, owner text included. */
function dbError(ownerText: string): Error {
  const err = new Error(`Failed query: insert into "recipe" values ($1)\nparams: ${ownerText}`, {
    cause: Object.assign(new Error('connection lost'), { code: '08006' }),
  });
  err.name = 'DrizzleQueryError';
  return err;
}

function mealForm(): FormData {
  const form = new FormData();
  form.set('id', '');
  form.set('name', 'Secret curry');
  form.set('portions', '4');
  form.set('text', '200 g secret chicken');
  form.set('notes', 'Gran');
  return form;
}

describe('meals actions on an unexpected error', () => {
  it('saveRecipeAction keeps the typed values and logs no owner text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    saveRecipe.mockRejectedValueOnce(dbError('Secret curry, 200 g secret chicken'));
    const result = await saveRecipeAction(initialEntryState, mealForm());
    expect(result.errors).toEqual({
      form: "Couldn't work that out right now. Your text is kept, so try again in a moment.",
    });
    expect(result.values).toEqual({ id: '', name: 'Secret curry', portions: '4', text: '200 g secret chicken', notes: 'Gran' });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toBe('Saving a meal failed: DrizzleQueryError (08006)');
  });

  it('saveRecipeAction checks the owner before anything else, outside the error handling', async () => {
    saveRecipe.mockClear();
    requireOwner.mockRejectedValueOnce(new Error('signed out'));
    await expect(saveRecipeAction(initialEntryState, mealForm())).rejects.toThrow('signed out');
    expect(saveRecipe).not.toHaveBeenCalled();
  });

  it('a line change gives the try-again message and logs no owner text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    setLineGrams.mockRejectedValueOnce(dbError('secret chicken'));
    const result = await setLineGramsAction('3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e', 100);
    expect(result.errors).toEqual({ form: "Couldn't do that right now. Try again in a moment." });
    expect(String(log.mock.calls[0][0])).toBe('Line change failed: DrizzleQueryError (08006)');
  });
});
