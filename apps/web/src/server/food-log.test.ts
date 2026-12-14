import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs } from '@/db/test-db';
import { logDayFor } from '@/domain/dates';
import {
  addFoodEntry,
  deleteFoodEntry,
  listFood,
  NotFoundError,
  updateFoodEntry,
  ValidationError,
} from './food-log';
import { addOtherUser, setup } from './test-helpers';

const now = new Date('2026-12-16T13:00:00Z');

describe('food log', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));
  afterEach(closeTestDbs);

  it('defaults the day to the previous day at 01:00 on a Monday', async () => {
    const { day } = await addFoodEntry(
      db,
      userId,
      { name: 'Toast', value: 300, unit: 'kcal' },
      new Date('2026-12-13T23:00:00Z'),
    );
    expect(day).toBe('2026-12-13');
  });

  it('kJ round trip', async () => {
    const { id } = await addFoodEntry(db, userId, { name: 'Yoghurt', value: 1250, unit: 'kj' }, now);
    const [row] = await listFood(db, userId, logDayFor(now));
    expect(row.kcal).toBeCloseTo(298.757, 2);
    expect(row.enteredValue).toBe(1250);
    expect(row.enteredUnit).toBe('kj');
    await updateFoodEntry(db, userId, id, { name: 'Yoghurt', value: 1250, unit: 'kj', day: row.day });
    const [again] = await listFood(db, userId, row.day);
    expect(again.enteredValue).toBe(1250);
    expect(again.kcal).toBeCloseTo(298.757, 2);
  });

  it('rejects 0 kcal and 10,001 kcal', async () => {
    for (const value of [0, 10_001]) {
      const err = await addFoodEntry(db, userId, { name: 'X', value, unit: 'kcal' }, now).catch((e) => e);
      expect(err).toBeInstanceOf(ValidationError);
      expect(err.fields.value).toBeDefined();
    }
    // 10,000 kcal is allowed; the kJ equivalent of 10,001 kcal is not.
    await addFoodEntry(db, userId, { name: 'X', value: 10_000, unit: 'kcal' }, now);
    await expect(
      addFoodEntry(db, userId, { name: 'X', value: 41_850, unit: 'kj' }, now),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects a day more than 7 days ahead and out-of-range macros', async () => {
    const err = await addFoodEntry(
      db,
      userId,
      { name: 'X', value: 100, unit: 'kcal', day: '2026-12-24', proteinG: 1001 },
      now,
    ).catch((e) => e);
    expect(Object.keys(err.fields).sort()).toEqual(['day', 'proteinG']);
    await addFoodEntry(db, userId, { name: 'X', value: 100, unit: 'kcal', day: '2026-12-23' }, now);
  });

  it('rejects updating an entry to a day 8 days ahead', async () => {
    const { id, day } = await addFoodEntry(db, userId, { name: 'Toast', value: 300, unit: 'kcal' }, now);
    const err = await updateFoodEntry(
      db,
      userId,
      id,
      { name: 'Toast', value: 300, unit: 'kcal', day: '2026-12-24' },
      now,
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields.day).toBeDefined();
    expect((await listFood(db, userId, day))[0].day).toBe(day);
  });

  it('treats a malformed id as not found', async () => {
    await expect(deleteFoodEntry(db, userId, 'not-a-uuid')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('stores macros and updates the entry', async () => {
    const { id, day } = await addFoodEntry(
      db,
      userId,
      { name: 'Eggs', value: 200, unit: 'kcal', proteinG: 14 },
      now,
    );
    await updateFoodEntry(db, userId, id, { name: 'Eggs x3', value: 300, unit: 'kcal', day });
    const [row] = await listFood(db, userId, day);
    expect(row.name).toBe('Eggs x3');
    expect(row.kcal).toBe(300);
    expect(row.proteinG).toBeNull();
  });

  it('will not touch another user\'s entry', async () => {
    const other = await addOtherUser(db);
    const { id, day } = await addFoodEntry(db, userId, { name: 'Toast', value: 300, unit: 'kcal' }, now);
    await expect(deleteFoodEntry(db, other, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      updateFoodEntry(db, other, id, { name: 'Hacked', value: 1, unit: 'kcal', day }),
    ).rejects.toBeInstanceOf(NotFoundError);
    const [row] = await listFood(db, userId, day);
    expect(row.name).toBe('Toast');
    await deleteFoodEntry(db, userId, id);
    expect(await listFood(db, userId, day)).toEqual([]);
  });
});
