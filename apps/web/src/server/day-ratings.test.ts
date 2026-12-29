import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { dayRating } from '@/db/schema';
import { closeTestDbs } from '@/db/test-db';
import type { DayRating } from '@/domain/day-rating';
import { listDayRatings, setDayRating } from './day-ratings';
import { ValidationError } from './errors';
import { saveProfile } from './profile';
import { addOtherUser, setGoalPace, setup } from './test-helpers';
import { loadWeekForecast } from './week';

const now = new Date('2026-12-16T13:00:00Z'); // Wednesday 15:00 local
const WEEK = '2026-12-14';

describe('day ratings', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  const fillProfile = async () => {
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
  };

  async function load(weekStart: string) {
    const r = await loadWeekForecast(db, userId, weekStart, now);
    if (r.status !== 'ok') throw new Error('expected ok');
    return r.forecast;
  }

  it('keeps the last rating given to a day, in one row', async () => {
    await setDayRating(db, userId, { day: WEEK, rating: 'big' }, now);
    await setDayRating(db, userId, { day: WEEK, rating: 'blowout' }, now);
    expect(await db.select().from(dayRating)).toHaveLength(1);
    expect(await listDayRatings(db, userId, WEEK, '2026-12-20')).toEqual(new Map([[WEEK, 'blowout']]));
  });

  it.each(['2026-12-16', '2026-12-17'])('refuses %s, which is not over', async (day) => {
    const err = await setDayRating(db, userId, { day, rating: 'big' }, now).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields).toEqual({ day: 'Only a day gone by can be rated.' });
  });

  it('refuses the evening before until 04:00', async () => {
    const night = new Date('2026-12-16T23:00:00Z'); // Thursday 01:00 local, still Wednesday's log day
    await expect(setDayRating(db, userId, { day: '2026-12-16', rating: 'big' }, night)).rejects.toBeInstanceOf(ValidationError);
    const morning = new Date('2026-12-17T02:00:00Z'); // Thursday 04:00 local
    await setDayRating(db, userId, { day: '2026-12-16', rating: 'big' }, morning);
    expect(await listDayRatings(db, userId, WEEK, '2026-12-20')).toEqual(new Map([['2026-12-16', 'big']]));
  });

  it('refuses a rating it does not know, and a day that is not one', async () => {
    const unknown = await setDayRating(db, userId, { day: WEEK, rating: 'huge' as DayRating }, now).catch((e) => e);
    expect(unknown).toBeInstanceOf(ValidationError);
    expect(unknown.fields).toEqual({ rating: 'Choose one of the ratings.' });
    await expect(setDayRating(db, userId, { day: 'Monday', rating: 'big' }, now)).rejects.toBeInstanceOf(ValidationError);
  });

  it("counts the owner's rating in the week, and nobody else's", async () => {
    await fillProfile();
    await setDayRating(db, await addOtherUser(db), { day: WEEK, rating: 'blowout' }, now);
    await setDayRating(db, userId, { day: '2026-12-15', rating: 'big' }, now);
    const { days } = await load(WEEK);
    expect(days[0].deficit).toBeCloseTo(0, 6);
    expect(days[1].deficit).toBeCloseTo(-500, 6);
  });

  it("a closed week's Sunday changes that week only", async () => {
    await fillProfile();
    const last = (await load('2026-12-07')).soFar;
    const current = (await load(WEEK)).soFar;
    await setDayRating(db, userId, { day: '2026-12-13', rating: 'blowout' }, now);
    expect((await load('2026-12-07')).soFar).toBeCloseTo(last - 1000, 6);
    expect((await load(WEEK)).soFar).toBeCloseTo(current, 6);
  });
});
