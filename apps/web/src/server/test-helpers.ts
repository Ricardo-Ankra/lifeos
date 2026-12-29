import { randomUUID } from 'node:crypto';
import type { Db } from '@/db/client';
import { goal, ingredient, recipe, recipeLine, user } from '@/db/schema';
import { createTestDb } from '@/db/test-db';

/** Inserts a user row directly, as Google sign-in would. */
export async function addUser(db: Db, email: string): Promise<string> {
  const id = randomUUID();
  await db.insert(user).values({ id, name: email, email, emailVerified: true });
  return id;
}

/** Fresh database with one user. Pair with `afterEach(closeTestDbs)`. */
export async function setup(): Promise<{ db: Db; userId: string }> {
  const db = await createTestDb();
  return { db, userId: await addUser(db, 'owner@example.test') };
}

/** A fat-loss goal at a fixed pace, as the migration makes from the old weekly figure. */
export async function setGoalPace(db: Db, userId: string, kgPerWeek: number, startDay = '2000-01-01'): Promise<void> {
  await db.insert(goal).values({ userId, kind: 'fat_loss', startDay, paceKind: 'fixed', paceValue: kgPerWeek });
}

/** Any goal version, replacing one saved on the same day: 1 kg a week of fat loss unless told otherwise. */
export async function setGoal(db: Db, userId: string, over: Partial<typeof goal.$inferInsert> = {}): Promise<void> {
  const row = { kind: 'fat_loss' as const, startDay: '2000-01-01', paceKind: 'fixed' as const, paceValue: 1, ...over, userId };
  await db.insert(goal).values(row).onConflictDoUpdate({ target: [goal.userId, goal.startDay], set: row });
}

export const addOtherUser = (db: Db) => addUser(db, 'other@example.test');

/** A one-portion recipe of 100 g of one ingredient with `kcal` per 100 g and 10 g protein. */
export async function addTestRecipe(db: Db, userId: string, name: string, kcal: number): Promise<string> {
  const [ing] = await db
    .insert(ingredient)
    .values({
      userId,
      name: `${name} stuff`,
      normName: `${name} stuff`.toLowerCase(),
      state: 'raw',
      kind: 'generic',
      kcal,
      proteinG: 10,
      carbsG: 0,
      fatG: 0,
      source: 'usda',
    })
    .returning({ id: ingredient.id });
  const [r] = await db.insert(recipe).values({ userId, name, portions: 1, ingredientText: '' }).returning({ id: recipe.id });
  await db.insert(recipeLine).values({
    recipeId: r.id,
    position: 0,
    sourceText: '100 g stuff',
    name: 'stuff',
    state: 'raw',
    grams: 100,
    ingredientId: ing.id,
  });
  return r.id;
}

/** A recipe of foods with their own calories and fibre per 100 g, for tests that follow fibre through. */
export async function addFibreRecipe(
  db: Db,
  userId: string,
  name: string,
  portions: number,
  foods: { name: string; grams: number; kcal: number; fibreG: number | null }[],
): Promise<string> {
  const [r] = await db.insert(recipe).values({ userId, name, portions, ingredientText: '' }).returning({ id: recipe.id });
  for (const [position, f] of foods.entries()) {
    const [ing] = await db
      .insert(ingredient)
      .values({
        userId,
        name: f.name,
        normName: f.name,
        state: 'raw',
        kind: 'generic',
        kcal: f.kcal,
        proteinG: 5,
        carbsG: 10,
        fatG: 1,
        fibreG: f.fibreG,
        source: 'usda',
      })
      .returning({ id: ingredient.id });
    await db.insert(recipeLine).values({
      recipeId: r.id,
      position,
      sourceText: `${f.grams} g ${f.name}`,
      name: f.name,
      state: 'raw',
      grams: f.grams,
      ingredientId: ing.id,
    });
  }
  return r.id;
}

/** 200 g of beans with a figure and 100 g of a wrap without one: 14.8 g known, 110 of 364 kcal not. */
export const BEANS_AND_WRAP = [
  { name: 'beans', grams: 200, kcal: 127, fibreG: 7.4 },
  { name: 'wrap', grams: 100, kcal: 110, fibreG: null },
];
