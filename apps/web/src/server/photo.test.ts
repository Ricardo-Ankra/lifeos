import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { ingredient } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { ValidationError } from './errors';
import { MealAiUnavailableError, type LabelReading, type MealAi, type Photo, type PhotoReading } from './meal-ai';
import { createFakeMealAi } from './meal-ai-fake';
import type { MealServices } from './meal-services';
import { MAX_NOTE, MAX_PHOTO_BYTES, NotALabelError, NothingInPhotoError, labelDraft, labelPer100g, readLabel, workOutPhoto } from './photo';
import { setup } from './test-helpers';
import { createFakeUsdaClient } from './usda-fake';

const per100: LabelReading = {
  name: 'x',
  energy: { value: 200, unit: 'kcal' },
  proteinG: 10,
  carbsG: 20,
  fatG: 5,
  fibreG: null,
  basis: 'per100g',
  servingG: null,
  servingName: null,
};
const perServing: LabelReading = {
  name: 'x',
  energy: { value: 200, unit: 'kcal' },
  proteinG: 5,
  carbsG: 30,
  fatG: 4,
  fibreG: null,
  basis: 'perServing',
  servingG: 50,
  servingName: null,
};

describe('labelPer100g', () => {
  it('converts kJ per 100 g to kcal', () => {
    const r = labelPer100g({
      name: 'x',
      energy: { value: 1630, unit: 'kj' },
      proteinG: 10,
      carbsG: 60,
      fatG: 8,
      fibreG: null,
      basis: 'per100g',
      servingG: 45,
      servingName: null,
    });
    expect(r.per100g?.kcal).toBeCloseTo(389.58, 1);
    expect(r.per100g).toMatchObject({ proteinG: 10, carbsG: 60, fatG: 8 });
    expect(r.needsCheck).toBe(false);
  });
  it('scales a per-serving reading to per 100 g', () => {
    const r = labelPer100g(perServing);
    expect(r.per100g).toEqual({ kcal: 400, proteinG: 10, carbsG: 60, fatG: 8, fibreG: null });
    expect(r.needsCheck).toBe(false);
  });
  it('reads the fibre on a label, scaled like the rest, and never asks for a check over it', () => {
    expect(labelPer100g({ ...per100, fibreG: 8.2 }).per100g?.fibreG).toBe(8.2);
    expect(labelPer100g({ ...perServing, fibreG: 4 })).toMatchObject({ per100g: { fibreG: 8 }, needsCheck: false });
    expect(labelPer100g({ ...per100, fibreG: null })).toMatchObject({ per100g: { fibreG: null }, needsCheck: false });
    expect(labelPer100g({ ...per100, energy: { value: 200, unit: 'kcal' }, fibreG: 180 })).toMatchObject({
      per100g: { kcal: 200, fibreG: null },
      needsCheck: false,
    });
  });
  it('a per-serving reading with no serving size has no figures and needs a check', () => {
    expect(labelPer100g({ ...perServing, servingG: null })).toEqual({ per100g: null, needsCheck: true });
  });
  it('figures that fail per100gProblem are kept but flagged', () => {
    const r = labelPer100g({ ...per100, proteinG: 70, carbsG: 60 });
    expect(r.needsCheck).toBe(true);
    expect(r.per100g).not.toBeNull();
  });
});

describe('labelDraft serving', () => {
  it('drops a serving above 5,000 g with its name, and keeps one at the limit', () => {
    const big = labelDraft({ ...per100, servingG: 5001, servingName: '1 tub' });
    expect(big.servingG).toBeNull();
    expect(big.servingName).toBeNull();
    const ok = labelDraft({ ...per100, servingG: 5000, servingName: '1 tub' });
    expect(ok).toMatchObject({ servingG: 5000, servingName: '1 tub' });
    expect(labelDraft({ ...per100, servingG: 0, servingName: 'x' })).toMatchObject({ servingG: null, servingName: null });
  });
});

describe('labelPer100g kJ read as kcal', () => {
  const yoghurt: LabelReading = { ...per100, energy: { value: 400, unit: 'kcal' }, proteinG: 4, carbsG: 6, fatG: 3 };
  it('flags a yoghurt label whose kJ was read as kcal', () => {
    expect(labelPer100g(yoghurt).needsCheck).toBe(true);
  });
  it('does not flag the same label read as kJ', () => {
    expect(labelPer100g({ ...yoghurt, energy: { value: 400, unit: 'kj' } }).needsCheck).toBe(false);
  });
  it('does not flag a muesli of 1630 kJ', () => {
    const muesli: LabelReading = { ...per100, energy: { value: 1630, unit: 'kj' }, proteinG: 10, carbsG: 60, fatG: 8 };
    expect(labelPer100g(muesli).needsCheck).toBe(false);
  });
  it('does not flag a near-zero drink', () => {
    const drink: LabelReading = { ...per100, energy: { value: 2, unit: 'kcal' }, proteinG: 0, carbsG: 0.5, fatG: 0 };
    expect(labelPer100g(drink).needsCheck).toBe(false);
  });
});

describe('workOutPhoto', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  const jpeg: Photo = { bytes: new Uint8Array(1000), mediaType: 'image/jpeg' };
  const fakeServices: MealServices = { ai: createFakeMealAi(), usda: createFakeUsdaClient() };
  const reading = (r: PhotoReading): MealServices => ({
    ai: { ...createFakeMealAi(), readPhoto: async () => r },
    usda: createFakeUsdaClient(),
  });
  const explodingAi: MealServices = {
    ai: {
      ...createFakeMealAi(),
      readPhoto: async () => {
        throw new Error('readPhoto must not be called');
      },
    } as MealAi,
    usda: createFakeUsdaClient(),
  };

  it('works a meal photo out into lines with ingredients', async () => {
    const result = await workOutPhoto(db, userId, jpeg, '', fakeServices);
    expect(result.kind).toBe('meal');
    if (result.kind !== 'meal') return;
    expect(result.lines).toHaveLength(2);
    for (const l of result.lines) {
      expect(l.ingredient).not.toBeNull();
      expect(l.amountGuessed).toBe(false);
    }
  });

  it('returns a label draft without saving anything', async () => {
    const result = await workOutPhoto(db, userId, jpeg, 'label', fakeServices);
    expect(result).toMatchObject({ kind: 'label', label: { name: 'Test muesli', servingG: 45, servingName: '1 bowl', needsCheck: false } });
    expect(await db.select().from(ingredient)).toHaveLength(0);
  });

  it('a per-serving label with no serving size has no figures', async () => {
    const result = await workOutPhoto(db, userId, jpeg, 'per serving', fakeServices);
    expect(result).toMatchObject({ kind: 'label', label: { per100g: null, servingG: null, needsCheck: true } });
  });

  it('passes the serving name through trimmed, cut to 40, and drops it without serving grams', async () => {
    const run = (label: LabelReading) => workOutPhoto(db, userId, jpeg, '', reading({ kind: 'label', label }));
    const a = await run({ ...per100, servingG: 45, servingName: '  2 biscuits ' });
    expect(a.kind === 'label' && a.label.servingName).toBe('2 biscuits');
    const b = await run({ ...per100, servingG: 45, servingName: 'z'.repeat(50) });
    expect(b.kind === 'label' && b.label.servingName).toBe('z'.repeat(40));
    const c = await run({ ...per100, servingG: null, servingName: '1 bar' });
    expect(c.kind === 'label' && c.label.servingName).toBeNull();
    const d = await run({ ...per100, servingG: 45, servingName: '   ' });
    expect(d.kind === 'label' && d.label.servingName).toBeNull();
    const e = await run({ ...per100, servingG: 0, servingName: '1 bar' });
    expect(e.kind === 'label' && e.label.servingName).toBeNull();
  });

  it('falls back to a generic name and trims a long one', async () => {
    const blank = await workOutPhoto(db, userId, jpeg, '', reading({ kind: 'label', label: { ...per100, name: '   ' } }));
    expect(blank).toMatchObject({ kind: 'label', label: { name: 'Packaged food' } });
    const long = await workOutPhoto(
      db,
      userId,
      jpeg,
      '',
      reading({ kind: 'label', label: { ...per100, name: 'y'.repeat(300) } }),
    );
    expect(long.kind === 'label' && long.label.name).toHaveLength(200);
  });

  it('throws NothingInPhotoError for none and for a meal with no lines', async () => {
    await expect(workOutPhoto(db, userId, jpeg, 'nothing', fakeServices)).rejects.toBeInstanceOf(NothingInPhotoError);
    await expect(workOutPhoto(db, userId, jpeg, '', reading({ kind: 'meal', lines: [] }))).rejects.toBeInstanceOf(
      NothingInPhotoError,
    );
  });

  it('throws NothingInPhotoError for a meal whose lines all have blank names', async () => {
    const base = (await createFakeMealAi().parse('2 egg', [])).at(0)!;
    const lines = [
      { ...base, name: '' },
      { ...base, name: '  ' },
    ];
    await expect(workOutPhoto(db, userId, jpeg, '', reading({ kind: 'meal', lines }))).rejects.toBeInstanceOf(
      NothingInPhotoError,
    );
  });

  it('throws a ValidationError saying to keep it to 40 foods for more than 40 meal lines', async () => {
    const base = (await createFakeMealAi().parse('2 egg', [])).at(0)!;
    const lines = Array.from({ length: 41 }, () => base);
    const err = await workOutPhoto(db, userId, jpeg, '', reading({ kind: 'meal', lines })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fields).toEqual({ photo: 'Keep it to 40 foods. Take a closer photo.' });
  });

  it('refuses a photo over 1.5 MB or of another type before calling the AI', async () => {
    const photoMessage = "Couldn't use that photo. Try taking it again from the camera.";
    const big: Photo = { bytes: new Uint8Array(MAX_PHOTO_BYTES + 1), mediaType: 'image/jpeg' };
    const gif = { bytes: new Uint8Array(10), mediaType: 'image/gif' } as unknown as Photo;
    for (const photo of [big, gif]) {
      const err = await workOutPhoto(db, userId, photo, '', explodingAi).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).fields.photo).toBe(photoMessage);
    }
  });

  it('refuses a note over 2,000 characters', async () => {
    const err = await workOutPhoto(db, userId, jpeg, 'a'.repeat(MAX_NOTE + 1), explodingAi).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fields.text).toBe('Keep the note to 2,000 characters.');
  });

  it('passes MealAiUnavailableError through', async () => {
    const down: MealServices = {
      ai: {
        ...createFakeMealAi(),
        readPhoto: async () => {
          throw new MealAiUnavailableError();
        },
      },
      usda: createFakeUsdaClient(),
    };
    await expect(workOutPhoto(db, userId, jpeg, '', down)).rejects.toBeInstanceOf(MealAiUnavailableError);
  });
});

describe('readLabel', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  const jpeg: Photo = { bytes: new Uint8Array(1000), mediaType: 'image/jpeg' };
  const labelReading: LabelReading = {
    name: 'Weet-Bix',
    energy: { value: 1500, unit: 'kj' },
    proteinG: 11,
    carbsG: 68,
    fatG: 1.5,
    fibreG: null,
    basis: 'per100g',
    servingG: 45,
    servingName: '2 biscuits',
  };
  const servicesReturning = (r: PhotoReading, spy?: (...args: unknown[]) => void): MealServices => ({
    ai: {
      ...createFakeMealAi(),
      readPhoto: async (...args: unknown[]) => {
        spy?.(...args);
        return r;
      },
    } as MealAi,
    usda: createFakeUsdaClient(),
  });

  it('gives the label draft with its serving', async () => {
    const draft = await readLabel(db, userId, jpeg, servicesReturning({ kind: 'label', label: labelReading }));
    expect(draft).toMatchObject({ name: 'Weet-Bix', servingG: 45, servingName: '2 biscuits' });
  });

  it('sends the label purpose and no note', async () => {
    const calls: unknown[][] = [];
    await readLabel(db, userId, jpeg, servicesReturning({ kind: 'label', label: labelReading }, (...a) => calls.push(a)));
    expect(calls).toHaveLength(1);
    const [photo, note, refs, purpose] = calls[0];
    expect(photo).toBe(jpeg);
    expect(note).toBeNull();
    expect(refs).toEqual([]);
    expect(purpose).toBe('label');
  });

  it('a meal or nothing is not a label', async () => {
    const base = (await createFakeMealAi().parse('2 egg', [])).at(0)!;
    for (const reading of [{ kind: 'meal', lines: [base] }, { kind: 'none' }] as PhotoReading[]) {
      await expect(readLabel(db, userId, jpeg, servicesReturning(reading))).rejects.toBeInstanceOf(NotALabelError);
    }
  });

  it('refuses an empty or oversized photo before any AI call', async () => {
    const exploding: MealServices = {
      ai: {
        ...createFakeMealAi(),
        readPhoto: async () => {
          throw new Error('readPhoto must not be called');
        },
      } as MealAi,
      usda: createFakeUsdaClient(),
    };
    const empty: Photo = { bytes: new Uint8Array(0), mediaType: 'image/jpeg' };
    const big: Photo = { bytes: new Uint8Array(MAX_PHOTO_BYTES + 1), mediaType: 'image/png' };
    for (const photo of [empty, big]) {
      const err = await readLabel(db, userId, photo, exploding).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).fields.photo).toBe("Couldn't use that photo. Try taking it again from the camera.");
    }
  });
});
