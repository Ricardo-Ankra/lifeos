import { openDb } from '../src/db/client';

// Runs before `next build`. On a Vercel production build it applies pending
// migrations to the production database, so new code never goes live without
// its tables. Anywhere else (local, CI, preview) it does nothing. If the
// migration fails, the build fails and the current deployment stays live.

async function main() {
  if (process.env.VERCEL_ENV !== 'production') {
    console.log('Skipping migrations: not a Vercel production build.');
    return;
  }
  // Schema changes go over a direct connection, not through the pooler.
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('Production build has no DATABASE_URL, so migrations cannot run.');
  }
  const handle = openDb({ ...process.env, DATABASE_URL: url });
  try {
    await handle.migrate();
    console.log(`Migrations applied (${handle.driver}).`);
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(
    'Migration failed:',
    err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error',
  );
  process.exit(1);
});
