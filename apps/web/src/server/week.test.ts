import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { goal, ingredient, planWeek, recipe, recipeLine } from '@/db/schema';
import { setDayRating } from './day-ratings';
import { addEater, listEaters } from './eaters';
import { addPlanItems } from './plan';
import { addPlannedWorkouts } from './planned-workouts';
import { confirmPlanItem, skipPlanItem } from './plan-log';
import { setLineGrams } from './recipes';
import { addFoodEntry } from './food-log';
import { saveProfile } from './profile';
import { deleteGymSession, saveGymSession } from './gym-sessions';
import { setGoal, setGoalPace, setup } from './test-helpers';
import { upsertWeighIn } from './weigh-ins';
import { addWorkout } from './workouts';
import type { Day } from '@/domain/dates';
import {
  carryInto,
  carryShortfall,
  loadBalanceDays,
  loadForecastWith,
  loadWeekForecast,
  setCarryOn,
  ValidationError,
} from './week';

const now = new Date('2026-12-16T13:00:00Z'); // Wednesday 15:00 local
const WEEK = '2026-12-14';
const NEXT = '2026-12-21';
const after = new Date('2026-12-22T10:00:00Z'); // once those days have passed, so weigh-ins can be dated in the week

describe('week forecast', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  /** The profile alone, with no goal yet. */
  async function fillSettings() {
    await saveProfile(
      db,
      userId,
      {
        sex: 'male',
        birthDate: '1990-12-15',
        heightCm: 180,
        startWeightKg: 95,
        ownerFloorKcal: null,
        proteinG: null,
        fatG: null,
        carbsG: null,
        fibreG: null,
        energyUnit: 'kcal',
      },
      now,
    );
  }

  async function fillProfile() {
    await fillSettings();
    await setGoalPace(db, userId, 1);
  }

  it('reports missing profile fields', async () => {
    const r = await loadWeekForecast(db, userId, WEEK, now);
    expect(r).toEqual({ status: 'incomplete', missing: ['sex', 'birthDate', 'heightCm', 'weight'] });
  });

  it('asks for a goal once the profile is complete', async () => {
    await fillSettings();
    expect(await loadWeekForecast(db, userId, WEEK, now)).toEqual({ status: 'incomplete', missing: ['goal'] });
  });

  it('adds workouts to come by the existing rules, and changes nothing else that is loaded', async () => {
    await fillProfile();
    const before = await loadWeekForecast(db, userId, WEEK, now);
    if (before.status !== 'ok') throw new Error('incomplete');
    await addPlannedWorkouts(
      db,
      userId,
      { kind: 'activity', name: '', activity: 'hiit', minutes: 60, kcal: 400, days: ['2026-12-18'] },
      now,
    );
    expect(await loadWeekForecast(db, userId, WEEK, now)).toEqual(before);
    const withPlanned = await loadForecastWith(db, userId, WEEK, now, [{ day: '2026-12-18', minutes: 60, kcal: 400 }]);
    expect(withPlanned!.projected - before.forecast.projected).toBeCloseTo(400 - before.forecast.baselineKcal / 24, 6);
  });

  it('has no forecast with workouts until the profile and goal are there', async () => {
    expect(await loadForecastWith(db, userId, WEEK, now, [])).toBeNull();
  });

  it('a new goal moves the whole current week and no closed week', async () => {
    await fillProfile();
    await setGoalPace(db, userId, 0.5, '2026-12-16'); // Wednesday
    const target = async (start: Day) => {
      const r = await loadWeekForecast(db, userId, start, now);
      if (r.status !== 'ok') throw new Error('expected ok');
      return r.forecast.targetDeficit;
    };
    expect(await target('2026-12-07')).toBe(7700);
    expect(await target(WEEK)).toBe(3850);
  });

  const ok = async (start: Day) => {
    const r = await loadWeekForecast(db, userId, start, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    return r;
  };

  it('uses the burn adjustment from the week it starts in, and leaves the week before alone', async () => {
    await fillProfile();
    const before = await ok(WEEK);
    const lastWeek = await ok('2026-12-07');
    await setGoal(db, userId, { startDay: '2026-12-16', burnAdjustKcal: -250 });
    const after = await ok(WEEK);
    expect(after.forecast.baselineKcal).toBeCloseTo(before.forecast.baselineKcal - 250, 6);
    expect(after.forecast.minimumKcal).toBe(before.forecast.minimumKcal);
    expect(await ok('2026-12-07')).toEqual(lastWeek);
  });

  describe('balance days', () => {
    beforeEach(async () => {
      await fillProfile();
      const eat = (day: Day, value: number) => addFoodEntry(db, userId, { name: 'Day', value, unit: 'kcal', day }, now);
      await eat('2026-12-08', 2000);
      await eat('2026-12-10', 2000);
      await eat('2026-12-11', 300);
      await setDayRating(db, userId, { day: '2026-12-09', rating: 'big' }, now);
    });

    it('gives each day its deficit and how it was counted, across two weeks', async () => {
      const days = await loadBalanceDays(db, userId, '2026-12-08', '2026-12-14', 0, now);
      expect(days.map((d) => d.day)).toEqual([
        '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14',
      ]);
      const burn = (await ok('2026-12-07')).forecast.baselineKcal;
      expect(days[0]).toEqual({ day: '2026-12-08', deficitKcal: expect.closeTo(burn - 2000, 6), fullLog: true, automatic: false });
      expect(days[1]).toEqual({ day: '2026-12-09', deficitKcal: expect.closeTo(-500, 6), fullLog: false, automatic: false });
      expect(days[3]).toEqual({ day: '2026-12-11', deficitKcal: expect.closeTo(0, 6), fullLog: false, automatic: true });
    });

    it('uses the adjustment given, whatever each week’s goal has', async () => {
      const day = '2026-12-08';
      const [plain] = await loadBalanceDays(db, userId, day, day, 0, now);
      const [less] = await loadBalanceDays(db, userId, day, day, -250, now);
      expect(less.deficitKcal).toBeCloseTo(plain.deficitKcal - 250, 6);
      await setGoal(db, userId, { startDay: '2026-12-07', burnAdjustKcal: 100 });
      expect(await loadBalanceDays(db, userId, day, day, 0, now)).toEqual([plain]);
    });

    it('gives none before there is a goal', async () => {
      await db.delete(goal);
      expect(await loadBalanceDays(db, userId, '2026-12-08', '2026-12-14', 0, now)).toEqual([]);
    });
  });

  it('a percentage goal follows the weight', async () => {
    await fillSettings();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    await db.insert(goal).values({ userId, kind: 'fat_loss', startDay: WEEK, paceKind: 'percent', paceValue: 0.7 });
    const r = await loadWeekForecast(db, userId, WEEK, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.forecast.targetDeficit).toBeCloseTo(4851, 6); // 0.63 kg
    expect(r.goal).toMatchObject({ startDay: WEEK, paceKind: 'percent' });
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

  it.each([undefined, 300])('counts a gym session the same as a workout with its figures (%s kcal typed)', async (kcal) => {
    await fillProfile();
    await addFoodEntry(db, userId, { name: 'Day', value: 2000, unit: 'kcal', day: WEEK }, now);
    const load = async () => {
      const r = await loadWeekForecast(db, userId, WEEK, now);
      if (r.status !== 'ok') throw new Error('expected ok');
      return r;
    };
    const without = await load();
    const session = {
      id: '00000000-0000-4000-8000-000000000100',
      name: 'Chest',
      day: WEEK,
      startedAt: '2026-12-14T16:00:00.000Z',
      minutes: 60,
      hard: false,
      kcal,
      exercises: [
        {
          exercise: { id: '00000000-0000-4000-8000-000000000001', name: 'Bench press', kind: 'weighted' as const },
          sets: [{ weightKg: 80, reps: 5 }],
        },
      ],
    };
    const saved = await saveGymSession(db, userId, session, now);
    const withSession = await load();
    // Less the hour of ordinary burn it took the place of.
    const { fullBurn } = without.forecast.days[0];
    expect(withSession.forecast.days[0].fullBurn).toBeCloseTo(fullBurn + saved.kcal - fullBurn / 24, 4);

    await deleteGymSession(db, userId, session.id);
    expect(await load()).toEqual(without);
    await addWorkout(db, userId, { name: 'Chest', activity: 'weights', kcal, minutes: 60, day: WEEK }, now);
    expect(await load()).toEqual(withSession);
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

  it('works out the burn from lean mass once there is a body fat reading, and leaves earlier weeks', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now, { bodyFatPct: 10 });
    const week = await loadWeekForecast(db, userId, WEEK, now);
    if (week.status !== 'ok') throw new Error('expected ok');
    expect(week.bmrKcal).toBeCloseTo(2119.6, 6); // 370 + 21.6 x 81
    const before = await loadWeekForecast(db, userId, '2026-12-07', now);
    if (before.status !== 'ok') throw new Error('expected ok');
    expect(before.bmrKcal).toBe(1905);
  });

  it('carries a shortfall once and is idempotent', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    const first = await carryShortfall(db, userId, WEEK, now);
    // Two missed days leave 5,845 out of reach; a quarter of next week's 7,700 is carried.
    expect(first).toEqual({ carried: 1925, dropped: 3920 });
    const second = await carryShortfall(db, userId, WEEK, now);
    expect(second).toEqual(first);
    const rows = await db.select().from(planWeek).where(eq(planWeek.userId, userId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ weekStart: '2026-12-21', carryInKcal: 1925 });
  });

  it('drops what was already carried and says so', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    await db.insert(planWeek).values({ userId, weekStart: WEEK, carryInKcal: 1500 });
    const r = await carryShortfall(db, userId, WEEK, now);
    expect(r).toEqual({ carried: 1925, dropped: 5420 });
    const [next] = await db.select().from(planWeek).where(eq(planWeek.weekStart, '2026-12-21'));
    expect(next.carryNote).toBe('5,420 kcal could not be carried into this week and was dropped.');
    const view = await loadWeekForecast(db, userId, '2026-12-21', now);
    if (view.status !== 'ok') throw new Error('expected ok');
    expect(view.carryNote).toBe(next.carryNote);
  });

  it('carries without a note when the whole shortfall fits', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    // A run of 1,000 kcal on each of five days ahead leaves less out of reach than the limit.
    for (const day of ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']) {
      await addWorkout(db, userId, { name: 'Run', kcal: 1000, minutes: 60, day }, now);
    }
    const r = await carryShortfall(db, userId, WEEK, now);
    expect(r.carried).toBeGreaterThan(0);
    expect(r.carried).toBeLessThan(1925);
    expect(r.dropped).toBe(0);
    const [next] = await db.select().from(planWeek).where(eq(planWeek.weekStart, NEXT));
    expect(next.carryNote).toBeNull();
  });

  it('limits the carry by the goal next week starts with', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    await setGoalPace(db, userId, 0.5, NEXT);
    expect((await carryShortfall(db, userId, WEEK, now)).carried).toBe(963); // a quarter of 3,850
  });

  it('counts a larger carry stored before the limit in full', async () => {
    await fillProfile();
    await db.insert(planWeek).values({ userId, weekStart: WEEK, carryInKcal: 5000 });
    const r = await loadWeekForecast(db, userId, WEEK, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    expect(r.forecast.targetDeficit).toBe(12700);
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
        ownerFloorKcal: null,
        proteinG: null,
        fatG: null,
        carbsG: null,
        fibreG: null,
        energyUnit: 'kcal',
      },
      now,
    );
    await setGoalPace(db, userId, 0.25); // an easy goal: the floor does not bind
    // Monday and Tuesday are logged, so neither counts as a missed day.
    for (const day of ['2026-12-14', '2026-12-15']) {
      await addFoodEntry(db, userId, { name: 'Day', value: 2000, unit: 'kcal', day }, now);
    }
    expect(await carryShortfall(db, userId, WEEK, now)).toEqual({ carried: 0, dropped: 0 });
    expect(await db.select().from(planWeek).where(eq(planWeek.userId, userId))).toEqual([]);
  });

  it('refuses to carry with an incomplete profile', async () => {
    await expect(carryShortfall(db, userId, WEEK, now)).rejects.toBeInstanceOf(ValidationError);
  });

  it('undoes a carry from the week it came from, and carrying again puts it back', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    const { carried } = await carryShortfall(db, userId, WEEK, now);
    expect(await carryInto(db, userId, NEXT)).toEqual({ kcal: carried, on: true });

    expect(await setCarryOn(db, userId, NEXT, false, now)).toBe(carried);
    expect(await carryInto(db, userId, NEXT)).toEqual({ kcal: carried, on: false });
    const off = await loadWeekForecast(db, userId, NEXT, now);
    if (off.status !== 'ok') throw new Error('expected ok');
    expect(off.carryInKcal).toBe(0);
    expect(off.undoneCarryKcal).toBe(carried);
    expect(off.forecast.targetDeficit).toBe(7700);

    // The carry button carries afresh and turns it back on.
    await carryShortfall(db, userId, WEEK, now);
    expect(await carryInto(db, userId, NEXT)).toEqual({ kcal: carried, on: true });
  });

  it('undoes a carry in the week it went into, and puts it back', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    await db.insert(planWeek).values({ userId, weekStart: WEEK, carryInKcal: 1500, carryNote: 'Dropped note.' });

    expect(await setCarryOn(db, userId, WEEK, false, now)).toBe(1500);
    const off = await loadWeekForecast(db, userId, WEEK, now);
    if (off.status !== 'ok') throw new Error('expected ok');
    expect(off).toMatchObject({ carryInKcal: 0, undoneCarryKcal: 1500, carryNote: null });
    expect(off.forecast.targetDeficit).toBe(7700);

    expect(await setCarryOn(db, userId, WEEK, true, now)).toBe(1500);
    const on = await loadWeekForecast(db, userId, WEEK, now);
    if (on.status !== 'ok') throw new Error('expected ok');
    expect(on).toMatchObject({ carryInKcal: 1500, undoneCarryKcal: 0, carryNote: 'Dropped note.' });
    expect(on.forecast.targetDeficit).toBe(7700 + 1500);
  });

  it('an undone carry in this week is not dropped again when this week carries on', async () => {
    await fillProfile();
    await upsertWeighIn(db, userId, WEEK, 90, now);
    await db.insert(planWeek).values({ userId, weekStart: WEEK, carryInKcal: 1500 });
    await setCarryOn(db, userId, WEEK, false, now);
    // The same as a week that never had a carry.
    expect(await carryShortfall(db, userId, WEEK, now)).toEqual({ carried: 1925, dropped: 3920 });
  });

  it('leaves the carry of a closed week alone', async () => {
    await fillProfile();
    await db.insert(planWeek).values({ userId, weekStart: '2026-12-07', carryInKcal: 500 });
    const err = await setCarryOn(db, userId, '2026-12-07', false, now).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(Object.values(err.fields)).toEqual(['That week has closed, so its carry cannot change.']);
    expect(await carryInto(db, userId, '2026-12-07')).toEqual({ kcal: 500, on: true });
  });

  it('says so when there is no carry to undo', async () => {
    await fillProfile();
    const err = await setCarryOn(db, userId, NEXT, false, now).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(Object.values(err.fields)).toEqual(['Nothing was carried into that week.']);
    expect(await carryInto(db, userId, NEXT)).toEqual({ kcal: 0, on: false });
  });
});

describe('week forecast with a plan', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  async function ready() {
    await saveProfile(
      db,
      userId,
      {
        sex: 'male',
        birthDate: '1990-12-15',
        heightCm: 180,
        startWeightKg: 95,
        ownerFloorKcal: null,
        proteinG: null,
        fatG: null,
        carbsG: null,
        fibreG: null,
        energyUnit: 'kcal',
      },
      now,
    );
    await setGoalPace(db, userId, 1);
    await upsertWeighIn(db, userId, WEEK, 90, now);
    const [owner] = await listEaters(db, userId);
    const [ing] = await db
      .insert(ingredient)
      .values({
        userId,
        name: 'Stew stuff',
        normName: 'stew stuff',
        state: 'raw',
        kind: 'generic',
        kcal: 600,
        proteinG: 10,
        carbsG: 0,
        fatG: 0,
        source: 'usda',
      })
      .returning({ id: ingredient.id });
    const [r] = await db.insert(recipe).values({ userId, name: 'Stew', portions: 1, ingredientText: '' }).returning({ id: recipe.id });
    const [line] = await db
      .insert(recipeLine)
      .values({ recipeId: r.id, position: 0, sourceText: '100 g stuff', name: 'stuff', state: 'raw', grams: 100, ingredientId: ing.id })
      .returning({ id: recipeLine.id });
    const plan = async (day: string, slot: 'breakfast' | 'lunch' | 'dinner' = 'dinner', eaterIds = [owner.id]) =>
      (await addPlanItems(db, userId, { recipeId: r.id, slot, days: [day], eaterIds }, now))[0];
    const week = async () => {
      const res = await loadWeekForecast(db, userId, WEEK, now);
      if (res.status !== 'ok') throw new Error('expected ok');
      return res.forecast;
    };
    return { owner, plan, week, lineId: line.id };
  }

  it('planned meals count on future days', async () => {
    const { plan, week, lineId } = await ready();
    // A day ahead counts at least the minimum (1,855 here), so the meal must be over it to move the week.
    await setLineGrams(db, userId, lineId, 400);
    const before = await week();
    await plan('2026-12-18', 'dinner');
    const after = await week();
    expect(after.days[4].intake).toBe(2400);
    expect(after.projected).not.toBe(before.projected);
  });

  it('today counts planned meals after their slot time', async () => {
    const { plan, week } = await ready();
    await plan('2026-12-16', 'lunch');
    await plan('2026-12-16', 'dinner');
    expect((await week()).days[2].intake).toBe(600);
  });

  it('a confirmed meal counts once', async () => {
    const { plan, week } = await ready();
    const first = await plan('2026-12-14', 'lunch');
    await plan('2026-12-14', 'dinner');
    await confirmPlanItem(db, userId, first, now);
    const day = (await week()).days[0];
    // Committed, not intake: a past day under the minimum counts at the burn.
    expect(day.committed).toBe(1200);
    expect(day.flags).toContain('unconfirmed');
  });

  it('skipped and not-eaten meals do not count', async () => {
    const { plan, week } = await ready();
    const sam = await addEater(db, userId, { name: 'Sam', factor: 1 });
    const skipped = await plan('2026-12-14', 'lunch');
    await skipPlanItem(db, userId, skipped, now);
    await plan('2026-12-14', 'dinner', [sam.id]);
    const day = (await week()).days[0];
    expect(day.flags).not.toContain('unconfirmed');
    expect(day.flags).toContain('assumed');
  });

  it('recipe edit moves planned, not confirmed', async () => {
    const { plan, week, lineId } = await ready();
    const first = await plan('2026-12-14', 'lunch');
    await plan('2026-12-14', 'dinner');
    await confirmPlanItem(db, userId, first, now);
    await setLineGrams(db, userId, lineId, 200);
    // Committed, not intake: a past day under the minimum counts at the burn.
    expect((await week()).days[0].committed).toBe(600 + 1200);
  });

  it('returns macros eaten per day alongside the forecast', async () => {
    const { plan } = await ready();
    const tuesday = new Date('2026-12-15T08:00:00Z'); // Tuesday 10:00 local
    await addFoodEntry(
      db,
      userId,
      { name: 'Chicken', value: 300, unit: 'kcal', day: '2026-12-14', proteinG: 30, carbsG: 0, fatG: 5 },
      tuesday,
    );
    await addFoodEntry(db, userId, { name: 'Snack', value: 200, unit: 'kcal', day: '2026-12-14' }, tuesday);
    await plan('2026-12-15', 'dinner');
    const res = await loadWeekForecast(db, userId, WEEK, tuesday);
    if (res.status !== 'ok') throw new Error('expected ok');
    expect(res.macroDays).toHaveLength(7);
    expect(res.macroDays[0].eaten.proteinG).toBe(30);
    expect(res.macroDays[0].kcalWithoutMacros).toBe(200);
    expect(res.macroDays[1].eaten.proteinG).toBe(0);
    expect(res.macroDays[1].committed.proteinG).toBe(10);
  });

  describe('maintenance and muscle gain', () => {
    const sunday = new Date('2026-12-27T13:00:00Z');
    const LAST = '2026-12-21';

    /** The worked example in the design: burn 2,106, minimum 1,755. */
    async function example(typed: { carbsG?: number; fibreG?: number } = {}) {
      await saveProfile(
        db,
        userId,
        {
          sex: 'male', birthDate: '1991-06-15', heightCm: 180, startWeightKg: 80, ownerFloorKcal: null,
          proteinG: null, fatG: null, carbsG: typed.carbsG ?? null, fibreG: typed.fibreG ?? null, energyUnit: 'kcal',
        },
        sunday,
      );
    }
    async function load(start: Day = LAST, at = sunday) {
      const r = await loadWeekForecast(db, userId, start, at);
      if (r.status !== 'ok') throw new Error('expected ok');
      return r;
    }

    it('judges a maintenance week by the burn, and adds a workout to that day’s carbs', async () => {
      await example();
      await setGoal(db, userId, { kind: 'maintenance', paceValue: 0, targetWeightKg: 80 });
      await addWorkout(db, userId, { name: 'Run', kcal: 300, minutes: 60, day: '2026-12-27' }, sunday);
      const w = await load();
      expect(w.forecast).toMatchObject({ kind: 'maintenance', targetDeficit: 0, shortfall: 0 });
      expect(w.forecast.days[6].goalIntake).toBeCloseTo(2318.25, 6); // 300 less the 87.75 burnt anyway
      expect(w.macros).toEqual({ proteinG: 128, fatG: 64, carbsG: 255 });
      expect(w.macroTargets[6]).toEqual({ proteinG: 128, fatG: 64, carbsG: 308 });
      expect(w.macroTargets[0]).toEqual(w.macros);
    });

    it('sets one fibre target for the week, which a workout does not raise', async () => {
      await example();
      await setGoal(db, userId, { kind: 'maintenance', paceValue: 0, targetWeightKg: 80 });
      await addWorkout(db, userId, { name: 'Run', kcal: 300, minutes: 60, day: '2026-12-27' }, sunday);
      expect((await load()).fibreTarget).toBe(29); // 14 g for each 1,000 of 2,106 kcal
    });

    it('uses the owner’s own fibre target', async () => {
      await example({ fibreG: 40 });
      await setGoal(db, userId);
      expect((await load()).fibreTarget).toBe(40);
    });

    it('counts the fibre of logged food', async () => {
      await example();
      await setGoal(db, userId);
      await addFoodEntry(db, userId, { name: 'Beans', value: 350, unit: 'kcal', fibreG: 6, day: '2026-12-22' }, sunday);
      expect((await load()).macroDays[1].fibre).toMatchObject({ kcal: 350, fibreG: 6, fibreUnknownKcal: 0 });
    });

    it('adds the workout to typed carbs too', async () => {
      await example({ carbsG: 200 });
      await setGoal(db, userId, { kind: 'maintenance', paceValue: 0, targetWeightKg: 80 });
      await addWorkout(db, userId, { name: 'Run', kcal: 300, minutes: 60, day: '2026-12-27' }, sunday);
      expect((await load()).macroTargets[6].carbsG).toBe(253);
    });

    it('eats a surplus on a gain', async () => {
      await example();
      await setGoal(db, userId, { kind: 'muscle_gain', paceKind: 'percent', paceValue: 0.25, targetWeightKg: 82 });
      const w = await load();
      expect(w.forecast.targetDeficit).toBeCloseTo(-1540, 6);
      expect(w.forecast.goalIntake).toBeCloseTo(2326, 6);
      expect(w.macros).toEqual({ proteinG: 144, fatG: 64, carbsG: 294 });
    });

    it('leaves fat-loss macros alone after a workout', async () => {
      await example();
      await setGoal(db, userId);
      await addWorkout(db, userId, { name: 'Run', kcal: 300, minutes: 60, day: '2026-12-27' }, sunday);
      const w = await load();
      expect(w.macroTargets[6]).toEqual(w.macros);
    });

    it('ignores a stored carry unless the goal is fat loss, and has it again on a change back', async () => {
      await example();
      await setGoal(db, userId, { kind: 'maintenance', startDay: '2026-12-27', paceValue: 0, targetWeightKg: 80 });
      await db.insert(planWeek).values({ userId, weekStart: LAST, carryInKcal: 500, carryNote: 'x' });
      const held = await load();
      expect(held).toMatchObject({ carryInKcal: 0, undoneCarryKcal: 0, carryNote: null, carryLimitKcal: 0 });
      expect(held.forecast.targetDeficit).toBe(0);
      expect(await carryShortfall(db, userId, LAST, sunday)).toEqual({ carried: 0, dropped: 0 });
      await setGoal(db, userId, { startDay: '2026-12-27' });
      const losing = await load();
      expect(losing).toMatchObject({ carryInKcal: 500, carryNote: 'x' });
      expect(losing.forecast.targetDeficit).toBe(8200);
    });

    it('keeps a closed week’s fat-loss result after a change to gain', async () => {
      await example();
      await setGoal(db, userId);
      await addFoodEntry(db, userId, { name: 'Day', value: 1900, unit: 'kcal', day: '2026-12-16' }, sunday);
      const before = await load('2026-12-14');
      await setGoal(db, userId, { kind: 'muscle_gain', startDay: '2026-12-27', paceValue: 0.25, targetWeightKg: 82 });
      // Only what it could pass on differs: the week after it now takes no carry.
      expect(await load('2026-12-14')).toEqual({ ...before, carryLimitKcal: 0 });
      expect((await load()).forecast.kind).toBe('muscle_gain');
    });
  });
});
