import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { getDb, type Db } from '@/db/client';

export function createAuth(db: Db) {
  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg' }),
    // Keep expected failures (wrong password and so on) out of test output only.
    logger: { disabled: Boolean(process.env.VITEST) },
    emailAndPassword: { enabled: true, disableSignUp: true },
    // Thirty days, pushed forward when the session is used and more than a day old.
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    // Lets server actions and route handlers set the session cookie.
    plugins: [nextCookies()],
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
