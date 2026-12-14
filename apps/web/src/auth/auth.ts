import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { getDb, type Db } from '@/db/client';
import { checkOwner } from './owner-gate';

export type AuthSettings = {
  ownerEmail?: string;
  googleClientId?: string;
  googleClientSecret?: string;
};

export function readAuthSettings(env: NodeJS.ProcessEnv = process.env): AuthSettings {
  return {
    ownerEmail: env.OWNER_EMAIL,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
  };
}

/** Options only, so the e2e prepare script can add a test-only plugin to the same setup. */
export function authOptions(db: Db, settings: AuthSettings) {
  const clientId = settings.googleClientId?.trim();
  const clientSecret = settings.googleClientSecret?.trim();
  const googleOn = Boolean(clientId && clientSecret);
  if (!googleOn && !process.env.VITEST) {
    console.error(
      'LifeOS sign-in: GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is not set, so Google sign-in is off.',
    );
  }
  return {
    database: drizzleAdapter(db, { provider: 'pg' }),
    // Keep expected failures (a refused account and so on) out of test output only.
    logger: { disabled: Boolean(process.env.VITEST) },
    // OAuth failures that ignore the per-request errorCallbackURL land on our page, not Better Auth's.
    onAPIError: { errorURL: '/sign-in' },
    // LifeOS never uses Google's tokens, so they are stored encrypted.
    account: { encryptOAuthTokens: true },
    // Runs before every user creation, account link and OAuth sign-in; fails closed.
    user: { validateUserInfo: ({ user }) => checkOwner(user, settings.ownerEmail) },
    ...(googleOn
      ? { socialProviders: { google: { clientId: clientId!, clientSecret: clientSecret!, prompt: 'select_account' as const } } }
      : {}),
    // Thirty days, pushed forward when the session is used and more than a day old.
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    // Lets server actions and route handlers set the session cookie.
    plugins: [nextCookies()],
  } satisfies BetterAuthOptions;
}

export function createAuth(db: Db, settings: AuthSettings = readAuthSettings()) {
  return betterAuth(authOptions(db, settings));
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
