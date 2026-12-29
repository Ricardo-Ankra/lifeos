import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { getProfile, saveProfile, ValidationError, type ProfileInput } from './profile';
import { setup } from './test-helpers';

const now = new Date('2026-12-16T13:00:00Z');
const full: ProfileInput = {
  sex: 'male',
  birthDate: '1990-12-17', // age 35 on the test day
  heightCm: 180,
  startWeightKg: 90,
  ownerFloorKcal: null,
  proteinG: null,
  fatG: null,
  carbsG: null,
  fibreG: null,
  energyUnit: 'kcal',
};

async function fieldsOf(p: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ValidationError) return e.fields;
    throw e;
  }
  throw new Error('expected a ValidationError');
}

describe('profile', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  it('creates a default profile on first read', async () => {
    const p = await getProfile(db, userId);
    expect(p.energyUnit).toBe('kcal');
    expect(p.sex).toBeNull();
  });

  it('saves a full profile', async () => {
    await saveProfile(db, userId, full, now);
    const p = await getProfile(db, userId);
    expect(p.heightCm).toBe(180);
    expect(p.birthDate).toBe('1990-12-17');
  });

  it('rejects an owner floor below the computed floor', async () => {
    const f = await fieldsOf(saveProfile(db, userId, { ...full, ownerFloorKcal: 1600 }, now));
    expect(f.ownerFloorKcal).toContain('1,855');
  });

  it('accepts an owner floor at the computed floor', async () => {
    await saveProfile(db, userId, { ...full, ownerFloorKcal: 1855 }, now);
    expect((await getProfile(db, userId)).ownerFloorKcal).toBe(1855);
  });

  it('rejects a floor above 4,000 and out-of-range body values', async () => {
    const f = await fieldsOf(
      saveProfile(
        db,
        userId,
        { ...full, ownerFloorKcal: 4001, heightCm: 90, startWeightKg: 25, proteinG: 1001 },
        now,
      ),
    );
    expect(Object.keys(f).sort()).toEqual(['heightCm', 'ownerFloorKcal', 'proteinG', 'startWeightKg']);
  });

  it('takes a whole fibre target from 1 to 100, or none', async () => {
    for (const fibreG of [0, 101, 27.5]) {
      const f = await fieldsOf(saveProfile(db, userId, { ...full, fibreG }, now));
      expect(f).toEqual({ fibreG: 'Fibre must be a whole number from 1 to 100 g.' });
    }
    for (const fibreG of [30, null]) {
      await saveProfile(db, userId, { ...full, fibreG }, now);
      expect((await getProfile(db, userId)).fibreG).toBe(fibreG);
    }
  });

  it('rejects ages outside 16 to 100', async () => {
    expect((await fieldsOf(saveProfile(db, userId, { ...full, birthDate: '2015-01-01' }, now))).birthDate).toBeDefined();
    expect((await fieldsOf(saveProfile(db, userId, { ...full, birthDate: '1900-01-01' }, now))).birthDate).toBeDefined();
  });

  it('uses the latest weigh-in rather than the start weight for the floor check', async () => {
    const { upsertWeighIn } = await import('./weigh-ins');
    await upsertWeighIn(db, userId, '2026-12-14', 90, now);
    const f = await fieldsOf(
      saveProfile(db, userId, { ...full, startWeightKg: 60, ownerFloorKcal: 1600 }, now),
    );
    expect(f.ownerFloorKcal).toContain('1,855');
  });

  it('uses body fat for the floor check, as the week does', async () => {
    const { upsertWeighIn } = await import('./weigh-ins');
    await upsertWeighIn(db, userId, '2026-12-14', 90, now, { bodyFatPct: 10 });
    const f = await fieldsOf(saveProfile(db, userId, { ...full, ownerFloorKcal: 1900 }, now));
    expect(f.ownerFloorKcal).toContain('2,120');
  });
});
