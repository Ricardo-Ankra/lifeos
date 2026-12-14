import { randomUUID } from 'node:crypto';
import { createOwner } from '@/auth/create-owner';
import type { Db } from '@/db/client';
import { createTestDb } from '@/db/test-db';
import { user } from '@/db/schema';

/** Fresh database with the owner, plus a helper to add a second (foreign) user row. */
export async function setup(): Promise<{ db: Db; userId: string }> {
  const db = await createTestDb();
  const { userId } = await createOwner(db, 'owner@example.test', 'correct horse battery', 'Owner');
  return { db, userId };
}

export async function addOtherUser(db: Db): Promise<string> {
  const id = randomUUID();
  await db.insert(user).values({ id, name: 'Other', email: 'other@example.test', emailVerified: true });
  return id;
}
