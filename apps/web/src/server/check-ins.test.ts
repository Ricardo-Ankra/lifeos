import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { foodLog, goal as goalTable, manualWorkout, weighIn } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import { addDays, type Day } from '@/domain/dates';
import type { GoalVersion } from '@/domain/goal';
import type { WeighIn } from '@/domain/targets';
import { acceptCheckIn, leaveCheckIn, loadCheckIn } from './check-ins';
import { ValidationError } from './errors';
import { listGoals } from './goals';
import { saveProfile } from './profile';
import { addOtherUser, setGoal, setup } from './test-helpers';
import { loadBalanceDays, loadWeekForecast } from './week';
import { upsertWeighIn } from './weigh-ins';

const now = new Date('2027-02-14T10:00:00Z'); // Sunday 12:00 local
const goal: GoalVersion = {
  kind: 'fat_loss', startDay: '2026-12-27', originDay: '2026-12-27', originWeightKg: 80, targetWeightKg: 72,
  targetDay: '2027-04-11', paceKind: 'percent', paceValue: 0.7, burnAdjustKcal: 0, hiddenUntil: null,
};

describe('check-ins', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => {
    ({ db, userId } = await setup());
    await fillProfile(userId);
    await setGoal(db, userId, goal);
  });
  afterEach(closeTestDbs);

  /** The worked example in the design: male, 35, 180 cm, 80 kg. */
  const fillProfile = (id: string) =>
    saveProfile(
      db,
      id,
      {
        sex: 'male', birthDate: '1991-06-15', heightCm: 180, startWeightKg: 80, ownerFloorKcal: null,
        proteinG: null, fatG: null, carbsG: null, fibreG: null, energyUnit: 'kcal',
      },
      now,
    );

  /** Seven weekly weigh-ins from 79.4 kg on 3 Jan, on the line a daily deficit of `scale` gives. */
  const weighWeekly = (scale: number, bodyFat: (i: number) => number | null = () => null) =>
    weigh(
      ...Array.from({ length: 7 }, (_, i) => ({
        day: addDays('2027-01-03', 7 * i), weightKg: 79.4 - (scale * 7 * i) / 7700, bodyFatPct: bodyFat(i),
      })),
    );
  const weigh = async (...weighIns: WeighIn[]) => {
    await db.insert(weighIn).values(weighIns.map((w) => ({ userId, ...w })));
  };

  const forecast = async (weekStart: Day) => {
    const r = await loadWeekForecast(db, userId, weekStart, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    return r.forecast;
  };

  /** Food from 3 Jan to 13 Feb that leaves each day at this deficit, with a workout so it is a full log. */
  async function logDays(deficit: number) {
    const workoutKcal = 500;
    for (let week = '2026-12-28'; week <= '2027-02-08'; week = addDays(week, 7)) {
      const { baselineKcal } = await forecast(week);
      const kcal = baselineKcal - deficit + workoutKcal - baselineKcal / 24;
      const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)).filter((d) => d >= '2027-01-03' && d <= '2027-02-13');
      await db.insert(foodLog).values(
        days.map((day) => ({
          userId, day, kcal, loggedAt: now, source: 'manual' as const, name: 'Day', enteredUnit: 'kcal' as const, enteredValue: kcal,
        })),
      );
      await db.insert(manualWorkout).values(days.map((day) => ({ userId, day, name: 'Gym', kcal: workoutKcal, minutes: 60 })));
    }
    const days = await loadBalanceDays(db, userId, '2027-01-03', '2027-02-13', 0, now);
    expect(days).toHaveLength(42);
    for (const d of days) expect(d).toMatchObject({ deficitKcal: expect.closeTo(deficit, 6), fullLog: true, automatic: false });
  }

  const shown = async () => {
    const s = await loadCheckIn(db, userId, now);
    if (s === null) throw new Error('expected a check-in');
    return s;
  };
  const accept = async () => acceptCheckIn(db, userId, (await shown()).key, now);
  const last = async () => (await listGoals(db, userId)).at(-1);
  const refused = (p: Promise<void>) => expect(p).rejects.toBeInstanceOf(ValidationError);

  describe('a burn that is off', () => {
    beforeEach(async () => {
      await weighWeekly(350);
      await logDays(600);
    });

    it('is found, and accepting it moves this week only', async () => {
      const { checkIn, key } = await shown();
      expect(checkIn).toMatchObject({ kind: 'burn', weeks: 6, changeKcal: -250 });
      const thisWeek = await forecast('2027-02-08');
      const lastWeek = await forecast('2027-02-01');
      await acceptCheckIn(db, userId, key, now);
      expect(await last()).toEqual({ ...goal, startDay: '2027-02-14', burnAdjustKcal: -250, hiddenUntil: '2027-02-28' });
      expect((await forecast('2027-02-08')).baselineKcal).toBeCloseTo(thisWeek.baselineKcal - 250, 6);
      expect(await forecast('2027-02-01')).toEqual(lastWeek);
    });

    it('is not suggested again once the wait is over', async () => {
      await accept();
      await db.update(goalTable).set({ hiddenUntil: null });
      expect((await loadCheckIn(db, userId, now))?.checkIn.kind).not.toBe('burn');
    });

    it('saves nothing for a second tap or a page that is out of date', async () => {
      const { key } = await shown();
      await upsertWeighIn(db, userId, '2027-02-14', 77.4, now); // from 77.49: still a burn suggestion, with other figures
      await refused(acceptCheckIn(db, userId, key, now));
      await refused(leaveCheckIn(db, userId, key, now));
      expect(await listGoals(db, userId)).toEqual([goal]);
      const next = (await shown()).key;
      await acceptCheckIn(db, userId, next, now);
      const saved = await listGoals(db, userId);
      await refused(acceptCheckIn(db, userId, next, now));
      expect(saved).toHaveLength(2);
      expect(await listGoals(db, userId)).toEqual(saved);
    });

    it('is saved once when two taps arrive together', async () => {
      const { key } = await shown();
      await Promise.allSettled([acceptCheckIn(db, userId, key, now), acceptCheckIn(db, userId, key, now)]);
      expect(await listGoals(db, userId)).toEqual([
        goal,
        { ...goal, startDay: '2027-02-14', burnAdjustKcal: -250, hiddenUntil: '2027-02-28' },
      ]);
    });

    it('can be left for 14 days, without a new version', async () => {
      await leaveCheckIn(db, userId, (await shown()).key, now);
      expect(await listGoals(db, userId)).toEqual([{ ...goal, hiddenUntil: '2027-02-28' }]);
      expect(await loadCheckIn(db, userId, now)).toBeNull();
      const wait = new Date('2027-02-27T10:00:00Z');
      expect(await loadCheckIn(db, userId, wait)).toBeNull();
      await upsertWeighIn(db, userId, '2027-02-28', 77, new Date('2027-02-28T10:00:00Z'));
      await setGoal(db, userId, { ...goal, targetWeightKg: 77.6, hiddenUntil: '2027-02-28' });
      expect(await loadCheckIn(db, userId, new Date('2027-02-28T10:00:00Z'))).toMatchObject({ checkIn: { kind: 'reached' } });
    });

    it('belongs to one owner', async () => {
      const other = await addOtherUser(db);
      await fillProfile(other);
      await setGoal(db, other, goal);
      expect(await loadCheckIn(db, other, now)).toBeNull();
      const { key } = await shown();
      await refused(acceptCheckIn(db, other, key, now));
      await refused(leaveCheckIn(db, other, key, now));
      expect(await listGoals(db, other)).toEqual([goal]);
      expect(await listGoals(db, userId)).toEqual([goal]);
      await leaveCheckIn(db, userId, key, now);
      expect(await listGoals(db, other)).toEqual([goal]);
    });

    it('is gone, with no error, once every weigh-in is deleted after accepting', async () => {
      await accept();
      await db.update(goalTable).set({ hiddenUntil: null });
      await db.delete(weighIn);
      expect(await loadCheckIn(db, userId, now)).toBeNull();
    });
  });

  it('adds to an adjustment already accepted', async () => {
    await weighWeekly(350);
    await logDays(700);
    await setGoal(db, userId, { ...goal, burnAdjustKcal: -100 });
    expect((await shown()).checkIn).toMatchObject({ kind: 'burn', changeKcal: -250 });
    await accept();
    expect(await last()).toMatchObject({ burnAdjustKcal: -350 });
  });

  it('moves the date to where the trend points', async () => {
    await weighWeekly(350);
    await logDays(350);
    expect((await shown()).checkIn.kind).toBe('late');
    await accept();
    expect(await last()).toEqual({
      ...goal, startDay: '2027-02-14', targetDay: '2027-06-15', paceKind: 'fixed', paceValue: expect.closeTo(0.31766, 4),
      hiddenUntil: '2027-02-28',
    });
  });

  it('refuses a late date it cannot name', async () => {
    await weighWeekly(200);
    await logDays(200);
    expect((await shown()).checkIn).toMatchObject({ kind: 'late', day: null });
    await refused(accept());
    expect(await listGoals(db, userId)).toEqual([goal]);
  });

  describe('losing lean mass', () => {
    beforeEach(async () => {
      await weighWeekly(600, (i) => (i < 2 ? 20 : i > 4 ? 19 : null));
      await logDays(600);
    });

    it('slows the pace, with a new date', async () => {
      expect((await shown()).checkIn.kind).toBe('lean');
      await accept();
      expect(await last()).toEqual({
        ...goal, startDay: '2027-02-14', targetDay: '2027-05-03', paceKind: 'percent', paceValue: 0.5, hiddenUntil: '2027-02-28',
      });
    });

    it('gives no date to a goal with no target', async () => {
      const open = { ...goal, originDay: null, originWeightKg: null, targetWeightKg: null, targetDay: null };
      await setGoal(db, userId, open);
      await accept();
      expect(await last()).toEqual({ ...open, startDay: '2027-02-14', paceValue: 0.5, hiddenUntil: '2027-02-28' });
    });
  });

  const lastTwo = (a: number, b: number) =>
    weigh({ day: '2027-02-07', weightKg: a }, { day: '2027-02-14', weightKg: b });

  it('holds the target once it is reached, from today and with no wait', async () => {
    await setGoal(db, userId, { ...goal, burnAdjustKcal: -100 });
    await lastTwo(72, 71.8);
    expect((await shown()).checkIn).toMatchObject({ kind: 'reached', canHold: true });
    await accept();
    expect(await last()).toEqual({
      kind: 'maintenance', startDay: '2027-02-14', originDay: '2027-02-14', originWeightKg: 71.8, targetWeightKg: 72,
      targetDay: null, paceKind: 'fixed', paceValue: 0, burnAdjustKcal: -100, hiddenUntil: null,
    });
    expect(await loadCheckIn(db, userId, now)).toBeNull();
  });

  it.each([
    ['reached, too far past to hold', goal, [68, 67.9], 'reached'],
    ['a date that has passed', { ...goal, targetDay: '2027-02-13' }, [75, 74], 'date_passed'],
    ['a held weight that drifted', { ...goal, kind: 'maintenance', targetWeightKg: 80, targetDay: null, paceKind: 'fixed', paceValue: 0 }, [76, 75.9], 'drifted'],
  ] as const)('%s has nothing to save, but can be left', async (_, from, [a, b], kind) => {
    await setGoal(db, userId, from);
    await lastTwo(a, b);
    expect((await shown()).checkIn.kind).toBe(kind);
    await refused(accept());
    expect(await listGoals(db, userId)).toEqual([from]);
    await leaveCheckIn(db, userId, (await shown()).key, now);
    expect(await listGoals(db, userId)).toEqual([{ ...from, hiddenUntil: '2027-02-28' }]);
  });

  it('a note about missing logs can be neither accepted nor left', async () => {
    await weighWeekly(200); // and nothing logged
    const { checkIn, key } = await shown();
    expect(checkIn).toEqual({ kind: 'few_logs', unlogged: 42, days: 42, scale: 'behind' });
    await refused(acceptCheckIn(db, userId, key, now));
    await refused(leaveCheckIn(db, userId, key, now));
    expect(await listGoals(db, userId)).toEqual([goal]);
  });

  it('has nothing to say with no weigh-ins, no goal or no profile', async () => {
    expect(await loadCheckIn(db, userId, now)).toBeNull();
    await db.delete(goalTable);
    expect(await loadCheckIn(db, userId, now)).toBeNull();
    expect(await loadCheckIn(db, await addOtherUser(db), now)).toBeNull();
  });
});
