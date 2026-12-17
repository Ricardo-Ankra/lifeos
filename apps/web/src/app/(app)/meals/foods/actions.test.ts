import { APICallError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const readLabel = vi.fn();
const saveLabelFood = vi.fn();
const updateFood = vi.fn();
const deleteFood = vi.fn();
const getProfile = vi.fn();
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const notFound = vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

vi.mock('@/auth/session', () => ({ requireOwner: async () => ({ userId: 'u1' }) }));
vi.mock('@/db/client', () => ({ getDb: () => ({}) }));
vi.mock('@/server/meal-services', () => ({ getMealServices: () => ({}) }));
vi.mock('@/server/profile', () => ({ getProfile: (...args: unknown[]) => getProfile(...args) }));
vi.mock('@/server/photo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/photo')>()),
  readLabel: (...args: unknown[]) => readLabel(...args),
}));
vi.mock('@/server/ingredients', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/ingredients')>()),
  saveLabelFood: (...args: unknown[]) => saveLabelFood(...args),
}));
vi.mock('@/server/my-foods', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/my-foods')>()),
  updateFood: (...args: unknown[]) => updateFood(...args),
  deleteFood: (...args: unknown[]) => deleteFood(...args),
}));
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirect(url),
  notFound: () => notFound(),
}));

import { initialEntryState } from '@/components/entry-state';
import { NotFoundError, ValidationError } from '@/server/errors';
import { MealAiUnavailableError } from '@/server/meal-ai';
import { NotALabelError } from '@/server/photo';
import { deleteFoodAction, saveScannedFoodAction, scanLabelAction, updateFoodAction } from './actions';

const BAD_UPLOAD = "Couldn't use that photo. Try taking it again from the camera.";
const apiError = (statusCode: number) =>
  new APICallError({ message: 'x', url: 'https://ai-gateway.vercel.sh', requestBodyValues: {}, statusCode });

beforeEach(() => {
  for (const m of [readLabel, saveLabelFood, updateFood, deleteFood, getProfile, revalidatePath, redirect, notFound]) m.mockClear();
  for (const m of [readLabel, saveLabelFood, updateFood, deleteFood, getProfile]) m.mockReset();
  getProfile.mockResolvedValue({ energyUnit: 'kj' });
});
afterEach(() => vi.restoreAllMocks());

describe('scanLabelAction', () => {
  const photoForm = (type = 'image/jpeg') => {
    const form = new FormData();
    form.set('photo', new Blob([new Uint8Array([1, 2, 3])], { type }), 'label.jpg');
    return form;
  };
  const draft = { name: 'Weet-Bix', per100g: null, servingG: 45, servingName: '2 biscuits', needsCheck: false };

  it('returns the draft and sends the photo bytes to readLabel', async () => {
    readLabel.mockResolvedValueOnce(draft);
    expect(await scanLabelAction(photoForm())).toEqual({ label: draft });
    const [, userId, photo] = readLabel.mock.calls[0];
    expect(userId).toBe('u1');
    expect(photo).toEqual({ bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' });
  });

  it('refuses a PDF without calling the AI', async () => {
    expect(await scanLabelAction(photoForm('application/pdf'))).toEqual({ error: BAD_UPLOAD });
    expect(readLabel).not.toHaveBeenCalled();
  });

  it('refuses a missing photo', async () => {
    expect(await scanLabelAction(new FormData())).toEqual({ error: BAD_UPLOAD });
    expect(readLabel).not.toHaveBeenCalled();
  });

  it('maps NotALabelError to the no-label message', async () => {
    readLabel.mockRejectedValueOnce(new NotALabelError());
    expect(await scanLabelAction(photoForm())).toEqual({
      error: "Couldn't see a nutrition label in that photo. Try again closer to the label.",
    });
  });

  it('maps a 429 cause to the rate-limit message', async () => {
    readLabel.mockRejectedValueOnce(new MealAiUnavailableError(undefined, { cause: apiError(429) }));
    expect(await scanLabelAction(photoForm())).toEqual({ error: 'Too many scans in a minute. Wait a moment and try again.' });
  });

  it('maps a 503 cause and a plain outage to the AI-down message', async () => {
    const down = { error: "Couldn't work that out right now. Try again in a moment." };
    readLabel.mockRejectedValueOnce(new MealAiUnavailableError(undefined, { cause: apiError(503) }));
    expect(await scanLabelAction(photoForm())).toEqual(down);
    readLabel.mockRejectedValueOnce(new MealAiUnavailableError());
    expect(await scanLabelAction(photoForm())).toEqual(down);
  });

  it('returns the first field message of a ValidationError', async () => {
    readLabel.mockRejectedValueOnce(new ValidationError({ photo: BAD_UPLOAD }));
    expect(await scanLabelAction(photoForm())).toEqual({ error: BAD_UPLOAD });
  });

  it('gives the AI-down message and logs no owner text on an unexpected error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new Error('Failed query: params: secret muesli', { cause: Object.assign(new Error('x'), { code: '08006' }) });
    err.name = 'DrizzleQueryError';
    readLabel.mockRejectedValueOnce(err);
    expect(await scanLabelAction(photoForm())).toEqual({ error: "Couldn't work that out right now. Try again in a moment." });
    expect(String(log.mock.calls[0][0])).toBe('Scanning a label failed: DrizzleQueryError (08006)');
  });
});

describe('saveScannedFoodAction', () => {
  const label = { value: 1500, unit: 'kj' as const, proteinG: 11, carbsG: 68, fatG: 1.5 };

  it('saves the food with its serving and returns the id', async () => {
    saveLabelFood.mockResolvedValueOnce('f1');
    const serving = { servingG: 45, servingName: '2 biscuits' };
    expect(await saveScannedFoodAction({ name: 'Weet-Bix', label, serving })).toEqual({ id: 'f1' });
    expect(saveLabelFood).toHaveBeenCalledWith({}, 'u1', 'Weet-Bix', label, serving);
    expect(revalidatePath).toHaveBeenCalledWith('/today');
  });

  it('returns the servingG error for 0 g without saving', async () => {
    const result = await saveScannedFoodAction({ name: 'Weet-Bix', label, serving: { servingG: 0, servingName: null } });
    expect(result).toEqual({ errors: { servingG: 'Enter a serving size above 0, up to 5,000 g.' } });
    expect(saveLabelFood).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('returns the fields of a ValidationError from saving', async () => {
    saveLabelFood.mockRejectedValueOnce(new ValidationError({ name: 'Enter a name.' }));
    const result = await saveScannedFoodAction({ name: '', label, serving: { servingG: null, servingName: null } });
    expect(result).toEqual({ errors: { name: 'Enter a name.' } });
  });
});

describe('updateFoodAction', () => {
  const form = (over: Record<string, string> = {}) => {
    const f = new FormData();
    const fields = {
      id: 'f1', name: ' Weet-Bix ', value: '1500', proteinG: '11', carbsG: '68', fatG: '1.5',
      servingG: '45', servingName: '2 biscuits', ...over,
    };
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it('passes figures in the profile energy unit and redirects with the saved id', async () => {
    updateFood.mockResolvedValueOnce(undefined);
    await expect(updateFoodAction(initialEntryState, form())).rejects.toThrow('NEXT_REDIRECT:/meals/foods?saved=f1');
    expect(updateFood).toHaveBeenCalledWith({}, 'u1', 'f1', {
      name: 'Weet-Bix',
      label: { value: 1500, unit: 'kj', proteinG: 11, carbsG: 68, fatG: 1.5 },
      serving: { servingG: 45, servingName: '2 biscuits' },
    });
    expect(revalidatePath).toHaveBeenCalledWith('/today');
  });

  it('turns blank serving grams and name into null', async () => {
    updateFood.mockResolvedValueOnce(undefined);
    await expect(updateFoodAction(initialEntryState, form({ servingG: '', servingName: '' }))).rejects.toThrow('NEXT_REDIRECT');
    expect(updateFood.mock.calls[0][3].serving).toEqual({ servingG: null, servingName: null });
  });

  it('returns field errors and the typed values', async () => {
    updateFood.mockRejectedValueOnce(new ValidationError({ servingG: 'Enter a serving size above 0, up to 5,000 g.' }));
    const result = await updateFoodAction(initialEntryState, form({ servingG: '0' }));
    expect(result.errors).toEqual({ servingG: 'Enter a serving size above 0, up to 5,000 g.' });
    expect(result.values?.servingG).toBe('0');
    expect(redirect).not.toHaveBeenCalled();
  });

  it('calls notFound for a missing or malformed food', async () => {
    updateFood.mockRejectedValueOnce(new NotFoundError('Food'));
    await expect(updateFoodAction(initialEntryState, form({ id: 'nope' }))).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('deleteFoodAction', () => {
  const form = (id = 'f1') => {
    const f = new FormData();
    f.set('id', id);
    return f;
  };

  it('redirects to the list on success', async () => {
    deleteFood.mockResolvedValueOnce(undefined);
    await expect(deleteFoodAction(initialEntryState, form())).rejects.toThrow('NEXT_REDIRECT:/meals/foods');
    expect(deleteFood).toHaveBeenCalledWith({}, 'u1', 'f1');
    expect(revalidatePath).toHaveBeenCalledWith('/today');
  });

  it('returns the in-use message for a food in a meal', async () => {
    const message = 'Used in Porridge. Remove it from that meal first.';
    deleteFood.mockRejectedValueOnce(new ValidationError({ form: message }));
    const result = await deleteFoodAction(initialEntryState, form());
    expect(result.errors).toEqual({ form: message });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('calls notFound for a missing food', async () => {
    deleteFood.mockRejectedValueOnce(new NotFoundError('Food'));
    await expect(deleteFoodAction(initialEntryState, form('nope'))).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
