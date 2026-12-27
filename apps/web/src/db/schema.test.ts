import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { migrationsFolder } from './client';
import { closeTestDbs, createTestDb } from './test-db';
import { addOtherUser, setup } from '../server/test-helpers';
import {
  eater,
  foodLog,
  goal,
  ingredient,
  ingredientProduct,
  planItem,
  planItemEater,
  priceHistory,
  product,
  profile,
  recipe,
  recipeLine,
  restaurant,
  restaurantDish,
  shopMark,
  user,
  weighIn,
} from './schema';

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

  it('one owner eater per user, names unique ignoring case', async () => {
    const { db, userId } = await setup();
    const otherId = await addOtherUser(db);
    await db.insert(eater).values({ userId, name: 'Me', portionFactor: 1, isOwner: true, position: 0 });
    await expect(db.insert(eater).values({ userId, name: 'Me too', portionFactor: 1, isOwner: true, position: 1 })).rejects.toThrow();
    await db.insert(eater).values({ userId, name: 'Sam', portionFactor: 0.5, position: 1 });
    await expect(db.insert(eater).values({ userId, name: 'sam', portionFactor: 0.5, position: 2 })).rejects.toThrow();
    await db.insert(eater).values({ userId: otherId, name: 'Sam', portionFactor: 0.5, position: 0 });
  });

  async function planFixture() {
    const { db, userId } = await setup();
    const [r] = await db.insert(recipe).values({ userId, name: 'Stew', portions: 4, ingredientText: '200 g rice' }).returning();
    const [item] = await db.insert(planItem).values({ userId, day: '2026-12-15', slot: 'dinner', recipeId: r.id, position: 0 }).returning();
    return { db, userId, r, item };
  }

  const logRow = (userId: string, planItemId?: string) => ({
    userId,
    day: '2026-12-15',
    loggedAt: new Date(),
    source: 'planned' as const,
    name: 'Stew',
    kcal: 500,
    enteredUnit: 'kcal' as const,
    enteredValue: 500,
    planItemId,
  });

  it('deleting a recipe removes its plan items and clears food_log.plan_item_id', async () => {
    const { db, userId, r, item } = await planFixture();
    const [log] = await db.insert(foodLog).values(logRow(userId, item.id)).returning();
    await db.delete(recipe).where(eq(recipe.id, r.id));
    expect(await db.select().from(planItem).where(eq(planItem.id, item.id))).toHaveLength(0);
    const [after] = await db.select().from(foodLog).where(eq(foodLog.id, log.id));
    expect(after.planItemId).toBeNull();
  });

  it('deleting an eater removes its plan_item_eater rows only', async () => {
    const { db, userId, item } = await planFixture();
    const [a] = await db.insert(eater).values({ userId, name: 'Me', portionFactor: 1, isOwner: true, position: 0 }).returning();
    const [b] = await db.insert(eater).values({ userId, name: 'Sam', portionFactor: 0.5, position: 1 }).returning();
    await db.insert(planItemEater).values([
      { planItemId: item.id, eaterId: a.id },
      { planItemId: item.id, eaterId: b.id },
    ]);
    await db.delete(eater).where(eq(eater.id, b.id));
    const rows = await db.select().from(planItemEater);
    expect(rows).toHaveLength(1);
    expect(rows[0].eaterId).toBe(a.id);
    expect(await db.select().from(planItem).where(eq(planItem.id, item.id))).toHaveLength(1);
  });

  it('one food_log row per plan item', async () => {
    const { db, userId, item } = await planFixture();
    await db.insert(foodLog).values(logRow(userId, item.id));
    await expect(db.insert(foodLog).values(logRow(userId, item.id))).rejects.toThrow();
    await db.insert(foodLog).values(logRow(userId));
    await db.insert(foodLog).values(logRow(userId));
  });

  const productRow = (shopProductId = 'P1') => ({ shop: 'woolworths' as const, shopProductId, name: 'Basmati rice 1kg', pagePath: '/prod/basmati-rice/_/A-P1' });

  it('product is unique per shop product id', async () => {
    const { db } = await setup();
    await db.insert(product).values(productRow());
    await expect(db.insert(product).values(productRow())).rejects.toThrow();
    await db.insert(product).values(productRow('P2'));
  });

  it('deleting a product removes its links and history', async () => {
    const { db, userId } = await setup();
    const [ing] = await db.insert(ingredient).values({ userId, name: 'Rice', normName: 'rice', state: 'raw', ...macros }).returning();
    const [p] = await db.insert(product).values(productRow()).returning();
    await db.insert(ingredientProduct).values({ userId, ingredientId: ing.id, productId: p.id, preferred: true });
    await db.insert(priceHistory).values({ productId: p.id, priceCents: 4999, onSpecial: false, source: 'shop', checkedAt: new Date() });
    await db.delete(product).where(eq(product.id, p.id));
    expect(await db.select().from(ingredientProduct)).toHaveLength(0);
    expect(await db.select().from(priceHistory)).toHaveLength(0);
    expect(await db.select().from(ingredient).where(eq(ingredient.id, ing.id))).toHaveLength(1);
  });

  it('deleting an ingredient clears links and marks', async () => {
    const { db, userId } = await setup();
    const [ing] = await db.insert(ingredient).values({ userId, name: 'Rice', normName: 'rice', state: 'raw', ...macros }).returning();
    const [p] = await db.insert(product).values(productRow()).returning();
    await db.insert(ingredientProduct).values({ userId, ingredientId: ing.id, productId: p.id, preferred: false });
    await db.insert(shopMark).values({ userId, weekStart: '2026-12-14', ingredientId: ing.id, ticked: true, alreadyHave: false });
    await db.delete(ingredient).where(eq(ingredient.id, ing.id));
    expect(await db.select().from(ingredientProduct)).toHaveLength(0);
    expect(await db.select().from(shopMark)).toHaveLength(0);
    expect(await db.select().from(product).where(eq(product.id, p.id))).toHaveLength(1);
  });

  it('deleting a product clears ingredient.nutrition_product_id', async () => {
    const { db, userId } = await setup();
    const [p] = await db.insert(product).values(productRow()).returning();
    const [ing] = await db
      .insert(ingredient)
      .values({ userId, name: 'Rice', normName: 'rice', state: 'raw', ...macros, nutritionProductId: p.id })
      .returning();
    expect(ing.nutritionProductId).toBe(p.id);
    await db.delete(product).where(eq(product.id, p.id));
    const [after] = await db.select().from(ingredient).where(eq(ingredient.id, ing.id));
    expect(after.nutritionProductId).toBeNull();
  });

  it('nutrition_source accepts product', async () => {
    const { db, userId } = await setup();
    const [ing] = await db
      .insert(ingredient)
      .values({ userId, name: 'Rice', normName: 'rice', state: 'raw', ...macros, source: 'product' })
      .returning();
    expect(ing.source).toBe('product');
    expect(ing.boughtAsIs).toBe(false);
  });

  it('a restaurant name is unique per owner', async () => {
    const { db, userId } = await setup();
    const otherId = await addOtherUser(db);
    await db.insert(restaurant).values({ userId, name: 'Nando\'s', normName: 'nandos' });
    await expect(db.insert(restaurant).values({ userId, name: 'Nandos', normName: 'nandos' })).rejects.toThrow();
    await db.insert(restaurant).values({ userId: otherId, name: 'Nando\'s', normName: 'nandos' });
  });

  it('a dish name is unique per restaurant and goes with it', async () => {
    const { db, userId } = await setup();
    const [r] = await db.insert(restaurant).values({ userId, name: 'Steers', normName: 'steers' }).returning();
    const dish = { restaurantId: r.id, name: 'Wacky Burger', normName: 'wacky burger', type: 'main' as const, kcal: 700, proteinG: 30, carbsG: 60, fatG: 35, basis: 'menu' as const };
    await db.insert(restaurantDish).values(dish);
    await expect(db.insert(restaurantDish).values(dish)).rejects.toThrow();
    await db.delete(restaurant).where(eq(restaurant.id, r.id));
    expect(await db.select().from(restaurantDish)).toHaveLength(0);
  });

  it('allows one goal version per owner per day', async () => {
    const { db, userId } = await setup();
    const row = { userId, kind: 'fat_loss' as const, startDay: '2026-12-27', paceKind: 'fixed' as const, paceValue: 1 };
    await db.insert(goal).values(row);
    await expect(db.insert(goal).values(row)).rejects.toThrow();
  });

  it('migration 0010 turns the old weekly figure into a goal, for complete profiles only', async () => {
    const { db, userId } = await setup();
    const otherId = await addOtherUser(db);
    await db.insert(profile).values({ userId, sex: 'male', birthDate: '1990-12-15', heightCm: 180, goalKgPerWeek: 0.8 });
    await db.insert(profile).values({ userId: otherId }); // opened the app once, never filled it in
    const sqlText = readFileSync(join(migrationsFolder, '0010_goal.sql'), 'utf8');
    const backfill = sqlText.split('--> statement-breakpoint').find((s) => s.includes('INSERT INTO "goal"'));
    await db.execute(sql.raw(backfill!));
    const rows = await db.select().from(goal);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId, kind: 'fat_loss', startDay: '2000-01-01', paceKind: 'fixed', paceValue: 0.8,
      originDay: null, originWeightKg: null, targetWeightKg: null, targetDay: null,
    });
  });
});
