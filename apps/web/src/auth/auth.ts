import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Db } from '@/db/client';

export function createAuth(db: Db) {
  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg' }),
    emailAndPassword: { enabled: true, disableSignUp: true },
  });
}

// Schema-generation instance for the Better Auth CLI only. drizzle.mock() never
// opens a connection; the app builds its real instance with createAuth(getDb()).
export const auth = createAuth(drizzle.mock() as unknown as Db);
