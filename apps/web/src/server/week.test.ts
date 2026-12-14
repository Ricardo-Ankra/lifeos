import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { planWeek } from '@/db/schema';
import { addFoodEntry } from './food-log';
import { saveProfile } from './profile';
import { setup } from './test-helpers';
import { upsertWeighIn } from './weigh-ins';
import { addWorkout } from './workouts';
import { carryShortfall, loadWeekForecast, ValidationError } from './week';

const now = new Date('2026-12-16T13:00:00Z'); // Wednesday 15:00 local
const WEEK = '2026-12-14';
const after = new Date('2026-12-22T10:00:00Z'); // once those days have passed, so weigh-ins can be dated in the week

describe('week forecast', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  async function fillProfile() {
    await saveProfile(
      db,
      userId,
      {
        sex: 'male',
        birthDate: '1990-12-15',
        heightCm: 180,
        startWeightKg: 95,
        goalKgPerWeek: 1.0,
        ownerFloorKcal: null,
        proteinG: null,
        fatG: null,
        carbsG: null,
        energyUnit: 'kcal',
      },
      now,
    );
  }

  it('reports missing profile fields', async () => {
    const r = await loadWeekForecast(db, userId, WEEK, now);
    expect(r).toEqual({ status: 'incomplete', missing: ['sex', 'birthDate', 'heightCm', 'weight'] });
  });

  it('builds a forecast from stored data', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    await addFoodEntry(db, userId, { name: 'Day', value: 2000, unit: 'kcal', day: WEEK }, now);
    await addWorkout(db, userId, { name: 'Run', kcal: 600, minutes: 60, day: WEEK }, now);
    const r = await loadWeekForecast(db, userId, WEEK, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.bmrKcal).toBe(1855);
    expect(r.forecast.days[0].burn).toBeCloseTo(2226 + 600 - 2226 / 24, 4);
    expect(r.forecast.days[0].intake).toBe(2000);
    expect(r.forecast.dailyTarget).toEqual({ intake: 1855, floorBinds: true });
    expect(r.macros).toEqual({ proteinG: 180, fatG: 72, carbsG: Math.round((1855 - 720 - 648) / 4) });
    expect(r.energyUnit).toBe('kcal');
    expect(r.carryNote).toBeNull();
  });

  it('uses weigh-ins up to the week\'s Sunday only, else the start weight', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, '2026-12-21', 80, after); // Monday after the week
    const start = await loadWeekForecast(db, userId, WEEK, now);
    if (start.status !== 'ok') throw new Error('expected ok');
    expect(start.bmrKcal).toBe(10 * 95 + 6.25 * 180 - 5 * 35 + 5);
    await upsertWeighIn(db, userId, '2026-12-20', 85, after); // the week's Sunday
    const sunday = await loadWeekForecast(db, userId, WEEK, now);
    if (sunday.status !== 'ok') throw new Error('expected ok');
    expect(sunday.bmrKcal).toBe(10 * 85 + 6.25 * 180 - 5 * 35 + 5);
  });

  it('carries a shortfall once and is idempotent', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    const first = await carryShortfall(db, userId, WEEK, now);
    expect(first.carried).toBeGreaterThan(0);
    expect(first.dropped).toBe(0);
    const second = await carryShortfall(db, userId, WEEK, now);
    expect(second).toEqual(first);
    const rows = await db.select().from(planWeek).where(eq(planWeek.userId, userId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ weekStart: '2026-12-21', carryInKcal: first.carried, carryNote: null });
  });

  it('drops what was already carried and says so', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    await db.insert(planWeek).values({ userId, weekStart: WEEK, carryInKcal: 1500 });
    const r = await carryShortfall(db, userId, WEEK, now);
    expect(r.dropped).toBe(1500);
    const [next] = await db.select().from(planWeek).where(eq(planWeek.weekStart, '2026-12-21'));
    expect(next.carryNote).toBe(
      '1,500 kcal from an earlier week could not be carried again and was dropped.',
    );
    const view = await loadWeekForecast(db, userId, '2026-12-21', now);
    if (view.status !== 'ok') throw new Error('expected ok');
    expect(view.carryNote).toBe(next.carryNote);
  });

  it('rejects a weekStart that is not a Monday or not a date', async () => {
    for (const bad of ['2026-12-16', '2026-13-40', 'monday']) {
      const err = await loadWeekForecast(db, userId, bad, now).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fields.weekStart).toBeDefined();
    }
    await expect(carryShortfall(db, userId, '2026-12-16', now)).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuses to carry a week that is not the current one', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    for (const closed of ['2026-12-07', '2026-12-21']) {
      const err = await carryShortfall(db, userId, closed, now).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(Object.values(err.fields)).toEqual(['That week has closed, so nothing was carried.']);
    }
    expect(await db.select().from(planWeek).where(eq(planWeek.userId, userId))).toEqual([]);
  });

  it('writes nothing when there is nothing to carry or drop', async () => {
    await saveProfile(
      db,
      userId,
      {
        sex: 'male',
        birthDate: '1990-12-15',
        heightCm: 180,
        startWeightKg: 95,
        goalKgPerWeek: 0.25, // an easy goal: the floor does not bind
        ownerFloorKcal: null,
        proteinG: null,
        fatG: null,
        carbsG: null,
        energyUnit: 'kcal',
      },
      now,
    );
    expect(await carryShortfall(db, userId, WEEK, now)).toEqual({ carried: 0, dropped: 0 });
    expect(await db.select().from(planWeek).where(eq(planWeek.userId, userId))).toEqual([]);
  });

  it('refuses to carry with an incomplete profile', async () => {
    await expect(carryShortfall(db, userId, WEEK, now)).rejects.toBeInstanceOf(ValidationError);
  });
});
