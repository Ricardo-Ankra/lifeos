import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { getDb, type Db } from '@/db/client';

export function createAuth(db: Db) {
  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg' }),
    // Keep expected failures (wrong password and so on) out of test output only.
    logger: { disabled: Boolean(process.env.VITEST) },
    emailAndPassword: { enabled: true, disableSignUp: true },
  });
}

let cached: ReturnType<typeof createAuth> | undefined;

/**
 * Lazy, cached app instance. Never build it at module load: `next build` imports
 * route modules with no database configured.
 */
export function getAuth() {
  cached ??= createAuth(getDb());
  return cached;
}
