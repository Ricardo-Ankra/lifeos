import { randomUUID } from 'node:crypto';
import type { Db } from '@/db/client';
import { ingredient, recipe, recipeLine, user } from '@/db/schema';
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
