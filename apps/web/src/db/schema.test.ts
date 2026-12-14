import { afterEach, describe, expect, it } from 'vitest';
import { closeTestDbs, createTestDb } from './test-db';
import { profile, user, weighIn } from './schema';

describe('db schema', () => {
  afterEach(closeTestDbs);

  it('applies migrations and enforces one weigh-in per day', async () => {
    const db = await createTestDb();
    const now = new Date();
    const [u] = await db.insert(user).values({ id: 'u1', name: 'Owner', email: 'owner@example.test', emailVerified: true, createdAt: now, updatedAt: now }).returning();
    await db.insert(weighIn).values({ userId: u.id, day: '2026-12-14', weightKg: 90 });
    await expect(db.insert(weighIn).values({ userId: u.id, day: '2026-12-14', weightKg: 89 })).rejects.toThrow();
  });

  it('defaults the goal to 1 kg and the unit to kcal', async () => {
    const db = await createTestDb();
    const now = new Date();
    await db.insert(user).values({ id: 'u1', name: 'Owner', email: 'owner@example.test', emailVerified: true, createdAt: now, updatedAt: now });
    const [p] = await db.insert(profile).values({ userId: 'u1' }).returning();
    expect(p.goalKgPerWeek).toBe(1);
    expect(p.energyUnit).toBe('kcal');
  });
});
