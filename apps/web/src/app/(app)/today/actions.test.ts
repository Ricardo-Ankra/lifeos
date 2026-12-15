import { afterEach, describe, expect, it, vi } from 'vitest';

const workOut = vi.fn();
const logTyped = vi.fn();

vi.mock('@/auth/session', () => ({ requireOwner: async () => ({ userId: 'u1' }) }));
vi.mock('@/db/client', () => ({ getDb: () => ({}) }));
vi.mock('@/server/meal-services', () => ({ getMealServices: () => ({}) }));
vi.mock('@/server/work-out', () => ({ workOut: (...args: unknown[]) => workOut(...args) }));
vi.mock('@/server/food-log', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/food-log')>()),
  logTyped: (...args: unknown[]) => logTyped(...args),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { logTypedAction, workOutTypedAction } from './actions';

afterEach(() => vi.restoreAllMocks());

describe('typed food actions on an unexpected error', () => {
  it('workOutTypedAction returns the try-again message and logs only the error name and message', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    workOut.mockRejectedValueOnce(new Error('connection reset'));
    const result = await workOutTypedAction('2 egg secret meal');
    expect(result).toEqual({ error: "Couldn't work that out right now. Your text is kept, so try again in a moment." });
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain('Error: connection reset');
    expect(String(log.mock.calls[0][0])).not.toContain('secret meal');
  });

  it('logTypedAction returns a form error instead of throwing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logTyped.mockRejectedValueOnce(new Error('db down'));
    const result = await logTypedAction({ text: '2 egg', lines: [] });
    expect(result.errors).toEqual({ form: "Couldn't do that right now. Try again in a moment." });
    expect(log).toHaveBeenCalledTimes(1);
  });
});
