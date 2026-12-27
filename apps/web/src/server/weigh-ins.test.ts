import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { setup, addOtherUser } from './test-helpers';
import {
  deleteWeighIn,
  listWeighIns,
  NotFoundError,
  upsertWeighIn,
  ValidationError,
} from './weigh-ins';

const NOW = new Date('2026-12-16T13:00:00Z');

describe('weigh-ins', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  it('replaces the weigh-in for the same day', async () => {
    await upsertWeighIn(db, userId, '2026-12-14', 91, NOW);
    await upsertWeighIn(db, userId, '2026-12-14', 90.4, NOW);
    const rows = await listWeighIns(db, userId, '2026-12-01', '2026-12-31');
    expect(rows).toHaveLength(1);
    expect(rows[0].weightKg).toBe(90.4);
  });

  it('rejects 25 kg', async () => {
    await expect(upsertWeighIn(db, userId, '2026-12-14', 25, NOW)).rejects.toBeInstanceOf(ValidationError);
  });

  it('accepts a weigh-in dated today and rejects one dated after today', async () => {
    await upsertWeighIn(db, userId, '2026-12-16', 90, NOW);
    const err = await upsertWeighIn(db, userId, '2026-12-17', 90, NOW).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.day).toBe("A weigh-in can't be in the future.");
  });

  it('counts the 00:00 to 04:00 window as the previous log day', async () => {
    const night = new Date('2026-12-16T23:00:00Z'); // Thu 01:00 local: the log day is still Wed
    await upsertWeighIn(db, userId, '2026-12-16', 90, night);
    await expect(upsertWeighIn(db, userId, '2026-12-17', 90, night)).rejects.toBeInstanceOf(ValidationError);
  });

  it('treats a malformed id as not found', async () => {
    await expect(deleteWeighIn(db, userId, 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lists only the requested range, in day order', async () => {
    await upsertWeighIn(db, userId, '2026-12-16', 90, NOW);
    await upsertWeighIn(db, userId, '2026-12-14', 91, NOW);
    await upsertWeighIn(db, userId, '2026-12-10', 89, NOW);
    const rows = await listWeighIns(db, userId, '2026-12-14', '2026-12-20');
    expect(rows.map((r) => r.day)).toEqual(['2026-12-14', '2026-12-16']);
  });

  it('deletes its own weigh-in and refuses another user\'s', async () => {
    const other = await addOtherUser(db);
    await upsertWeighIn(db, userId, '2026-12-14', 91, NOW);
    const [row] = await listWeighIns(db, userId, '2026-12-14', '2026-12-14');
    await expect(deleteWeighIn(db, other, row.id)).rejects.toBeInstanceOf(NotFoundError);
    await deleteWeighIn(db, userId, row.id);
    expect(await listWeighIns(db, userId, '2026-12-14', '2026-12-14')).toEqual([]);
  });

  describe('InBody readings', () => {
    const DAY = '2026-12-14';
    const save = (weightKg: number, readings?: { bodyFatPct?: number; muscleKg?: number }) =>
      upsertWeighIn(db, userId, DAY, weightKg, NOW, readings);
    const fieldsOf = async (p: Promise<unknown>) => (await p.then(() => ({ fields: {} }), (e) => e)).fields;

    it('saves both, and keeps them when the day is saved again without them', async () => {
      await save(78.6, { bodyFatPct: 18.9, muscleKg: 35.6 });
      expect((await listWeighIns(db, userId, DAY, DAY))[0]).toMatchObject({ weightKg: 78.6, bodyFatPct: 18.9, muscleKg: 35.6 });
      await save(78.4);
      expect((await listWeighIns(db, userId, DAY, DAY))[0]).toMatchObject({ weightKg: 78.4, bodyFatPct: 18.9, muscleKg: 35.6 });
    });

    it('lists null for a weigh-in without them', async () => {
      await save(80);
      expect((await listWeighIns(db, userId, DAY, DAY))[0]).toMatchObject({ bodyFatPct: null, muscleKg: null });
    });

    it('refuses readings out of range', async () => {
      for (const bodyFatPct of [2.9, 60.1, Number.NaN]) {
        expect(await fieldsOf(save(80, { bodyFatPct }))).toEqual({ bodyFatPct: 'Body fat must be from 3 to 60%.' });
      }
      for (const muscleKg of [9, 71]) {
        expect(await fieldsOf(save(80, { muscleKg }))).toEqual({ muscleKg: 'Muscle must be from 10 to 70 kg.' });
      }
      expect(await listWeighIns(db, userId, DAY, DAY)).toEqual([]);
    });

    it('refuses muscle that is not below the lean mass', async () => {
      expect(await fieldsOf(save(80, { bodyFatPct: 20, muscleKg: 64 }))).toEqual({
        muscleKg: 'Muscle must be less than your lean mass (64 kg).',
      });
      await save(80, { bodyFatPct: 20, muscleKg: 63.9 });
    });

    it('checks muscle sent alone against the body fat already stored', async () => {
      await save(80, { bodyFatPct: 20 });
      expect(await fieldsOf(save(80, { muscleKg: 65 }))).toEqual({
        muscleKg: 'Muscle must be less than your lean mass (64 kg).',
      });
    });
  });
});
