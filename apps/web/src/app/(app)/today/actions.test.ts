import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const workOut = vi.fn();
const logTyped = vi.fn();
const applyLabel = vi.fn();
const workOutPhoto = vi.fn();
const logLabel = vi.fn();
const deleteFoodEntry = vi.fn();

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
  logLabel: (...args: unknown[]) => logLabel(...args),
  deleteFoodEntry: (...args: unknown[]) => deleteFoodEntry(...args),
}));
vi.mock('@/server/photo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/photo')>()),
  workOutPhoto: (...args: unknown[]) => workOutPhoto(...args),
}));
vi.mock('@/server/ingredients', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/ingredients')>()),
  applyLabel: (...args: unknown[]) => applyLabel(...args),
}));
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));

import { MealAiUnavailableError } from '@/server/meal-ai';
import { NotFoundError, ValidationError } from '@/server/errors';
import { NothingInPhotoError } from '@/server/photo';
import { labelTypedLineAction, logLabelAction, logTypedAction, undoLogAction, workOutPhotoAction, workOutTypedAction } from './actions';

beforeEach(() => {
  for (const m of [workOut, logTyped, applyLabel, workOutPhoto, logLabel, deleteFoodEntry, revalidatePath]) m.mockReset();
});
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

describe('photo actions', () => {
  const photoForm = (note = '') => {
    const form = new FormData();
    form.set('photo', new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }), 'meal.jpg');
    form.set('note', note);
    return form;
  };

  it('returns the bad-upload message when there is no photo', async () => {
    const form = new FormData();
    form.set('note', 'curry');
    expect(await workOutPhotoAction(form)).toEqual({ error: "Couldn't use that photo. Try taking it again from the camera." });
    expect(workOutPhoto).not.toHaveBeenCalled();
  });

  it('passes the bytes, type and note to workOutPhoto', async () => {
    workOutPhoto.mockResolvedValueOnce({ kind: 'meal', lines: [] });
    await workOutPhotoAction(photoForm('with rice'));
    const [, userId, photo, note] = workOutPhoto.mock.calls[0];
    expect(userId).toBe('u1');
    expect(photo).toEqual({ bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' });
    expect(note).toBe('with rice');
  });

  it('maps NothingInPhotoError to the nothing-seen message', async () => {
    workOutPhoto.mockRejectedValueOnce(new NothingInPhotoError());
    expect(await workOutPhotoAction(photoForm())).toEqual({
      error: "Couldn't see any food or a label in that photo. Try again closer, or type what you ate.",
    });
  });

  it('maps MealAiUnavailableError to the AI-down message', async () => {
    workOutPhoto.mockRejectedValueOnce(new MealAiUnavailableError());
    expect(await workOutPhotoAction(photoForm())).toEqual({ error: "Couldn't work that out right now. Try again in a moment." });
  });

  it('logs no owner text on an unexpected error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    workOutPhoto.mockRejectedValueOnce(dbError('secret curry'));
    const result = await workOutPhotoAction(photoForm('secret curry'));
    expect(result).toEqual({ error: "Couldn't work that out right now. Try again in a moment." });
    expect(String(log.mock.calls[0][0])).toBe('Working out a photo failed: DrizzleQueryError (08006)');
  });

  it('logLabelAction returns a form error and logs no owner text on an unexpected error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logLabel.mockRejectedValueOnce(dbError('secret muesli'));
    const result = await logLabelAction({
      name: 'secret muesli',
      label: { value: 100, unit: 'kcal', proteinG: 1, carbsG: 1, fatG: 1 },
      grams: 50,
    });
    expect(result.errors).toEqual({ form: "Couldn't do that right now. Try again in a moment." });
    expect(String(log.mock.calls[0][0])).toBe('Logging a label failed: DrizzleQueryError (08006)');
  });
  it('rejects a file that is not an image without calling workOutPhoto', async () => {
    const form = new FormData();
    form.set('photo', new Blob(['x'], { type: 'application/pdf' }), 'x.pdf');
    expect(await workOutPhotoAction(form)).toEqual({ error: "Couldn't use that photo. Try taking it again from the camera." });
    expect(workOutPhoto).not.toHaveBeenCalled();
  });

  it('returns the first field message of a ValidationError', async () => {
    const message = "Couldn't use that photo. Try taking it again from the camera.";
    workOutPhoto.mockRejectedValueOnce(new ValidationError({ photo: message }));
    expect(await workOutPhotoAction(photoForm())).toEqual({ error: message });
  });

  const labelInput = {
    name: 'Muesli',
    label: { value: 100, unit: 'kcal' as const, proteinG: 1, carbsG: 1, fatG: 1 },
    grams: 50,
  };

  it('logLabelAction reports saved and revalidates on success', async () => {
    logLabel.mockResolvedValueOnce({ id: 'e1', day: '2026-12-16', name: 'Test muesli, 50 g', kcal: 195 });
    const result = await logLabelAction(labelInput);
    expect(result.saved).toBe(1);
    expect(result.logged).toEqual({ id: 'e1', day: '2026-12-16', name: 'Test muesli, 50 g', kcal: 195 });
    expect(result.errors).toEqual({});
    expect(revalidatePath).toHaveBeenCalledWith('/today');
  });

  it('logLabelAction returns the fields of a ValidationError', async () => {
    logLabel.mockRejectedValueOnce(new ValidationError({ grams: 'Enter an amount above 0, up to 5,000 g.' }));
    const result = await logLabelAction({ ...labelInput, grams: 0 });
    expect(result.errors).toEqual({ grams: 'Enter an amount above 0, up to 5,000 g.' });
    expect(result.saved).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('logTypedAction on success', () => {
  it('returns what was logged', async () => {
    logTyped.mockResolvedValueOnce({ id: 'e2', day: '2026-12-16', name: '2 eggs', kcal: 269 });
    const result = await logTypedAction({ text: '2 eggs', lines: [] });
    expect(result.saved).toBe(1);
    expect(result.logged).toEqual({ id: 'e2', day: '2026-12-16', name: '2 eggs', kcal: 269 });
  });
});

describe('undoLogAction', () => {
  it('deletes the entry and revalidates', async () => {
    deleteFoodEntry.mockResolvedValueOnce(undefined);
    expect(await undoLogAction('e1')).toEqual({ ok: true });
    expect(deleteFoodEntry).toHaveBeenCalledWith({}, 'u1', 'e1');
    expect(revalidatePath).toHaveBeenCalledWith('/today');
  });

  it('reads as done when the entry is already gone', async () => {
    deleteFoodEntry.mockRejectedValueOnce(new NotFoundError('Food entry'));
    expect(await undoLogAction('e1')).toEqual({ ok: true });
  });

  it('returns a plain message on any other error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    deleteFoodEntry.mockRejectedValueOnce(dbError('secret meal'));
    expect(await undoLogAction('e1')).toEqual({
      error: "Couldn't undo that right now. Try again, or delete it from the entries below.",
    });
    expect(String(log.mock.calls[0][0])).not.toContain('secret meal');
  });
});
