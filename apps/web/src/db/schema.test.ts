import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { closeTestDbs, createTestDb } from './test-db';
import { addOtherUser, setup } from '../server/test-helpers';
import { foodLog, ingredient, profile, recipe, recipeLine, user, weighIn } from './schema';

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

  const macros = { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3, source: 'usda' as const, kind: 'generic' as const };

  it('ingredient names are unique per owner and state', async () => {
    const { db, userId } = await setup();
    const otherId = await addOtherUser(db);
    const row = (uid: string, state: 'raw' | 'cooked') => ({ userId: uid, name: 'Rice', normName: 'rice', state, ...macros });
    await db.insert(ingredient).values(row(userId, 'raw'));
    await expect(db.insert(ingredient).values(row(userId, 'raw'))).rejects.toThrow();
    await db.insert(ingredient).values(row(userId, 'cooked'));
    await db.insert(ingredient).values(row(otherId, 'raw'));
  });

  it('deleting a recipe cascades its lines and nulls food_log.recipe_id', async () => {
    const { db, userId } = await setup();
    const [r] = await db.insert(recipe).values({ userId, name: 'Stew', portions: 4, ingredientText: '200 g rice' }).returning();
    await db.insert(recipeLine).values({ recipeId: r.id, position: 0, sourceText: '200 g rice', name: 'rice', state: 'raw', quantity: 200, unit: 'g', grams: 200 });
    const [log] = await db
      .insert(foodLog)
      .values({ userId, day: '2026-12-15', loggedAt: new Date(), source: 'recipe', name: 'Stew', kcal: 500, enteredUnit: 'kcal', enteredValue: 500, recipeId: r.id })
      .returning();
    await db.delete(recipe).where(eq(recipe.id, r.id));
    expect(await db.select().from(recipeLine).where(eq(recipeLine.recipeId, r.id))).toHaveLength(0);
    const [after] = await db.select().from(foodLog).where(eq(foodLog.id, log.id));
    expect(after.recipeId).toBeNull();
  });

  it('food_log accepts source recipe', async () => {
    const { db, userId } = await setup();
    const [log] = await db
      .insert(foodLog)
      .values({ userId, day: '2026-12-15', loggedAt: new Date(), source: 'recipe', name: 'Stew', kcal: 500, enteredUnit: 'kcal', enteredValue: 500 })
      .returning();
    expect(log.source).toBe('recipe');
  });
});
