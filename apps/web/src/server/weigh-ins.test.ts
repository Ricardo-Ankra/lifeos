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
});
