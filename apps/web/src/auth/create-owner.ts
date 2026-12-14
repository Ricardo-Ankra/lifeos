import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { account, user } from '@/db/schema';
import type { Db } from '@/db/client';

/**
 * Creates the one and only account. There is no public sign-up, so this is the
 * only way a user row ever appears. The password is hashed with Better Auth's own
 * hasher so signInEmail can verify it.
 */
export async function createOwner(
  db: Db,
  email: string,
  password: string,
  name: string,
): Promise<{ userId: string }> {
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  const existing = await db.select({ id: user.id }).from(user).limit(1);
  if (existing.length > 0) {
    throw new Error('An account already exists; this app has a single owner.');
  }
  const userId = randomUUID();
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id: userId, name, email: email.toLowerCase(), emailVerified: true });
    await tx.insert(account).values({
      id: randomUUID(),
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
    });
  });
  return { userId };
}
