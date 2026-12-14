import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/db/client';
import { setup, addOtherUser } from './test-helpers';
import {
  deleteWeighIn,
  listWeighIns,
  NotFoundError,
  upsertWeighIn,
  ValidationError,
} from './weigh-ins';

describe('weigh-ins', () => {
  let db: Db;
  let userId: string;
  beforeEach(async () => ({ db, userId } = await setup()));

  it('replaces the weigh-in for the same day', async () => {
    await upsertWeighIn(db, userId, '2026-12-14', 91);
    await upsertWeighIn(db, userId, '2026-12-14', 90.4);
    const rows = await listWeighIns(db, userId, '2026-12-01', '2026-12-31');
    expect(rows).toHaveLength(1);
    expect(rows[0].weightKg).toBe(90.4);
  });

  it('rejects 25 kg', async () => {
    await expect(upsertWeighIn(db, userId, '2026-12-14', 25)).rejects.toBeInstanceOf(ValidationError);
  });

  it('lists only the requested range, in day order', async () => {
    await upsertWeighIn(db, userId, '2026-12-16', 90);
    await upsertWeighIn(db, userId, '2026-12-14', 91);
    await upsertWeighIn(db, userId, '2026-12-30', 89);
    const rows = await listWeighIns(db, userId, '2026-12-14', '2026-12-20');
    expect(rows.map((r) => r.day)).toEqual(['2026-12-14', '2026-12-16']);
  });

  it('deletes its own weigh-in and refuses another user\'s', async () => {
    const other = await addOtherUser(db);
    await upsertWeighIn(db, userId, '2026-12-14', 91);
    const [row] = await listWeighIns(db, userId, '2026-12-14', '2026-12-14');
    await expect(deleteWeighIn(db, other, row.id)).rejects.toBeInstanceOf(NotFoundError);
    await deleteWeighIn(db, userId, row.id);
    expect(await listWeighIns(db, userId, '2026-12-14', '2026-12-14')).toEqual([]);
  });
});
