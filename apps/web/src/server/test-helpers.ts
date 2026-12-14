import { randomUUID } from 'node:crypto';
import type { Db } from '@/db/client';
import { user } from '@/db/schema';
import { createTestDb } from '@/db/test-db';

/** Inserts a user row directly (no password hashing); createOwner is covered in the auth tests. */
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
