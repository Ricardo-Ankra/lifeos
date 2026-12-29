import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { ValidationError } from './errors';
import { listGoals, loadGoalScreen, saveGoal, type GoalChoice } from './goals';
import { saveProfile } from './profile';
import { addOtherUser, setGoal, setGoalPace, setup } from './test-helpers';
import { upsertWeighIn } from './weigh-ins';

const now = new Date('2026-12-27T10:00:00Z'); // Sunday 12:00 local

describe('goals', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  /** The worked example in the design: male, 35, 180 cm, 80 kg, losing 1 kg a week as migrated. */
  async function ready(startWeightKg = 80) {
    await fillProfile(startWeightKg);
    await setGoalPace(db, userId, 1);
  }

  async function fillProfile(startWeightKg: number) {
    await saveProfile(
      db,
      userId,
      {
        sex: 'male',
        birthDate: '1991-06-15',
        heightCm: 180,
        startWeightKg,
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

  const saveKind = (kind: GoalChoice['kind'], targetWeightKg: number, targetDay: string | null = null, at = now) =>
    saveGoal(db, userId, { kind, choice: targetDay === null ? 'recommended' : 'own', targetWeightKg, targetDay }, at);
  const save = (choice: GoalChoice['choice'], targetWeightKg: number, targetDay: string | null = null, at = now) =>
    saveGoal(db, userId, { kind: 'fat_loss', choice, targetWeightKg, targetDay }, at);

  async function fieldsOf(p: Promise<unknown>): Promise<Record<string, string>> {
    const err = await p.then(() => null, (e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    return err.fields;
  }

  it('saves the recommended plan as a percentage, starting today', async () => {
    await ready();
    await save('recommended', 72);
    const versions = await listGoals(db, userId);
    expect(versions).toHaveLength(2);
    expect(versions[1]).toEqual({
      kind: 'fat_loss', startDay: '2026-12-27', originDay: '2026-12-27', originWeightKg: 80,
      targetWeightKg: 72, targetDay: '2027-04-11', paceKind: 'percent', paceValue: 0.7,
      burnAdjustKcal: 0, hiddenUntil: null,
    });
  });

  it('saves an own date as a fixed pace', async () => {
    await ready();
    await save('own', 72, '2027-02-21');
    expect((await listGoals(db, userId))[1]).toMatchObject({ paceKind: 'fixed', paceValue: 1, targetDay: '2027-02-21' });
  });

  it('replaces today’s version, and keeps the origin on a later change', async () => {
    await ready();
    await save('recommended', 72);
    await save('recommended', 74);
    const today = await listGoals(db, userId);
    expect(today).toHaveLength(2);
    expect(today[1].targetWeightKg).toBe(74);
    const later = new Date('2027-01-20T10:00:00Z');
    await upsertWeighIn(db, userId, '2027-01-20', 78, later);
    await save('recommended', 73, null, later);
    expect((await listGoals(db, userId))[2]).toMatchObject({
      startDay: '2027-01-20', originDay: '2026-12-27', originWeightKg: 80, targetWeightKg: 73,
    });
  });

  it('takes a corrected first weight as the start when the goal is saved again', async () => {
    await ready();
    await upsertWeighIn(db, userId, '2026-12-27', 90, now); // mistyped
    await save('recommended', 72);
    await upsertWeighIn(db, userId, '2026-12-27', 80, now);
    await save('recommended', 72);
    expect((await listGoals(db, userId))[1]).toMatchObject({ originDay: '2026-12-27', originWeightKg: 80 });
  });

  it('takes a corrected starting weight from Settings when there is no weigh-in', async () => {
    await ready(90); // mistyped
    await save('recommended', 72);
    await fillProfile(80);
    await save('recommended', 72);
    expect((await listGoals(db, userId))[1]).toMatchObject({ originDay: '2026-12-27', originWeightKg: 80 });
  });

  it('takes the correction on a later day too, and not the later weight', async () => {
    await ready();
    await upsertWeighIn(db, userId, '2026-12-26', 90, now); // mistyped, the day before the goal
    await save('recommended', 72);
    const later = new Date('2027-01-03T10:00:00Z');
    await upsertWeighIn(db, userId, '2026-12-26', 80, later);
    await upsertWeighIn(db, userId, '2027-01-03', 79, later);
    await save('recommended', 72, null, later);
    expect((await listGoals(db, userId))[2]).toMatchObject({ originDay: '2026-12-27', originWeightKg: 80 });
  });

  it('starts on the log day, which rolls over at 04:00', async () => {
    await ready();
    await save('recommended', 72, null, new Date('2026-12-27T23:00:00Z')); // Monday 01:00 local
    expect((await listGoals(db, userId))[1].startDay).toBe('2026-12-27');
  });

  it('refuses a date that has become too fast, and saves nothing', async () => {
    await ready();
    const tomorrow = new Date('2026-12-28T10:00:00Z');
    expect(await fieldsOf(save('own', 72, '2027-02-21', tomorrow))).toEqual({
      targetDay: 'That needs more than 1 kg a week. The earliest date is 22 Feb 2027.',
    });
    expect(await listGoals(db, userId)).toHaveLength(1);
  });

  it('refuses what the screen would not offer', async () => {
    await ready();
    expect(await fieldsOf(save('own', 72))).toEqual({ targetDay: 'Choose a date.' });
    expect(await fieldsOf(save('recommended', 79.8))).toEqual({
      targetWeightKg: 'Choose a target at least 0.5 kg below your weight now (80 kg).',
    });
    expect(await fieldsOf(save('recommended', Number.NaN))).toEqual({ targetWeightKg: 'Enter a target weight in kg.' });
    expect(await fieldsOf(save('own', 72, '2027-02-30'))).toEqual({ targetDay: 'Enter a valid date.' });
    expect(Object.keys(await fieldsOf(save('fastest' as GoalChoice['choice'], 72)))).toEqual(['choice']);
    expect(await listGoals(db, userId)).toHaveLength(1);
  });

  it('ignores the date when the recommended plan is chosen', async () => {
    await ready();
    await save('recommended', 72, '2026-12-30'); // too fast as an own date
    expect((await listGoals(db, userId))[1]).toMatchObject({ paceKind: 'percent', targetDay: '2027-04-11' });
  });

  it('refuses a goal before the profile is complete', async () => {
    expect(Object.keys(await fieldsOf(save('recommended', 72)))).toEqual(['form']);
    expect(await loadGoalScreen(db, userId, now)).toEqual({
      status: 'incomplete', missing: ['sex', 'birthDate', 'heightCm', 'weight'],
    });
  });

  it('keeps one owner’s goals from another', async () => {
    await ready();
    await save('recommended', 72);
    expect(await listGoals(db, await addOtherUser(db))).toEqual([]);
  });

  it('loads what the screen starts from', async () => {
    await ready();
    const before = await loadGoalScreen(db, userId, now);
    expect(before).toMatchObject({
      status: 'ok',
      context: {
        today: '2026-12-27', weightKg: 80, heightCm: 180, minimumKcal: 1755,
        typed: { proteinG: null, fatG: null, carbsG: null, fibreG: null },
      },
      current: { startDay: '2000-01-01', paceValue: 1 },
      weighedOn: null,
      energyUnit: 'kcal',
    });
    await save('recommended', 72);
    await upsertWeighIn(db, userId, '2026-12-26', 79, now);
    expect(await loadGoalScreen(db, userId, now)).toMatchObject({
      context: { weightKg: 79 }, current: { targetWeightKg: 72 }, weighedOn: '2026-12-26',
    });
  });

  describe('maintenance and muscle gain', () => {
    const later = new Date('2027-01-20T10:00:00Z');
    const last = async () => (await listGoals(db, userId)).at(-1);

    it('saves maintenance with no date and no pace', async () => {
      await ready();
      await saveKind('maintenance', 80, '2027-02-21'); // a date left in the box counts for nothing
      expect(await last()).toEqual({
        kind: 'maintenance', startDay: '2026-12-27', originDay: '2026-12-27', originWeightKg: 80,
        targetWeightKg: 80, targetDay: null, paceKind: 'fixed', paceValue: 0,
        burnAdjustKcal: 0, hiddenUntil: null,
      });
    });

    it('saves a gain, recommended and by date', async () => {
      await ready();
      await saveKind('muscle_gain', 82);
      expect(await last()).toMatchObject({ kind: 'muscle_gain', paceKind: 'percent', paceValue: 0.25, targetDay: '2027-03-07' });
      await saveKind('muscle_gain', 82, '2027-02-21');
      expect(await last()).toMatchObject({ paceKind: 'fixed', paceValue: 0.25, targetDay: '2027-02-21' });
    });

    it('starts a new effort for a different kind', async () => {
      await ready();
      await save('recommended', 72);
      await upsertWeighIn(db, userId, '2027-01-20', 78, later);
      await saveKind('muscle_gain', 80, null, later);
      expect(await last()).toMatchObject({ originDay: '2027-01-20', originWeightKg: 78 });
    });

    it('keeps the start when the kind is changed and changed back on one day', async () => {
      await ready();
      await save('recommended', 72);
      await upsertWeighIn(db, userId, '2026-12-27', 80, now);
      await upsertWeighIn(db, userId, '2027-01-20', 78, later);
      await saveKind('maintenance', 78, null, later);
      expect(await last()).toMatchObject({ originDay: '2027-01-20', originWeightKg: 78 });
      await save('recommended', 72, null, later);
      expect(await last()).toMatchObject({ kind: 'fat_loss', originDay: '2026-12-27', originWeightKg: 80 });
    });

    it('refuses a weight to hold too far away, and a gain target that is no gain', async () => {
      await ready();
      expect(await fieldsOf(saveKind('maintenance', 72))).toEqual({
        targetWeightKg: 'That is more than 3 kg from your weight now (80 kg). Choose Lose fat or Build muscle to get there first.',
      });
      expect(Object.keys(await fieldsOf(saveKind('muscle_gain', 80)))).toEqual(['targetWeightKg']);
      expect(await listGoals(db, userId)).toHaveLength(1);
    });
  });

  describe('the burn adjustment', () => {
    const adjusted = {
      startDay: '2026-12-26', originDay: '2026-12-26', originWeightKg: 80, targetWeightKg: 72,
      targetDay: '2027-04-10', burnAdjustKcal: -250, hiddenUntil: '2027-01-09',
    };
    const last = async () => (await listGoals(db, userId)).at(-1);
    beforeEach(async () => {
      await ready();
      await setGoal(db, userId, adjusted);
    });

    it('moves the burn the Goal screen plans with, and not the minimum', async () => {
      const screen = await loadGoalScreen(db, userId, now);
      if (screen.status !== 'ok') throw new Error('incomplete');
      expect(screen.context.baselineKcal).toBeCloseTo(1856, 6); // 2,106 less 250
      expect(screen.context.minimumKcal).toBe(1755);
    });

    it('stays, with the wait, when the same kind of goal is changed', async () => {
      await save('recommended', 74);
      expect(await last()).toMatchObject({ startDay: '2026-12-27', burnAdjustKcal: -250, hiddenUntil: '2027-01-09' });
    });

    it('stays for another kind of goal, which ends the wait, there and back on one day', async () => {
      await saveKind('maintenance', 80);
      expect(await last()).toMatchObject({ kind: 'maintenance', burnAdjustKcal: -250, hiddenUntil: null });
      await save('recommended', 72);
      expect(await last()).toMatchObject({ kind: 'fat_loss', burnAdjustKcal: -250, hiddenUntil: null });
    });
  });
});
