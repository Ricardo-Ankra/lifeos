import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import { authOptions, readAuthSettings } from '../src/auth/auth';
import { openDb } from '../src/db/client';
import { assertSafeE2eDir } from '../src/db/e2e-dir';
import { recipe, user } from '../src/db/schema';
import { TEST_OWNER } from '../e2e/test-owner';

// Runs before the dev server starts: PGlite file databases are single-process, so the
// database must be fully prepared and closed before the server opens it.
async function main() {
  process.env.DATABASE_URL = '';
  const statePath = process.env.E2E_STORAGE_STATE;
  if (!statePath) throw new Error('E2E_STORAGE_STATE is not set.');
  // The directory comes from the Playwright config (argument or E2E_PGLITE_DIR), never from
  // PGLITE_DIR, which may point at real data. The guard refuses anything but our own e2e folders.
  const dir = assertSafeE2eDir(process.argv[2] ?? process.env.E2E_PGLITE_DIR, process.cwd());
  process.env.PGLITE_DIR = dir;
  rmSync(dir, { recursive: true, force: true });
  const handle = openDb();
  try {
    await handle.migrate();
    const userId = randomUUID();
    await handle.db
      .insert(user)
      .values({ id: userId, name: TEST_OWNER.name, email: TEST_OWNER.email, emailVerified: true });
    // The PWA run cannot build a meal through the UI (the fake AI is refused in a production
    // build), so it asks for one meal to be seeded: the Week tab only shows Add buttons with a meal.
    if (process.env.E2E_SEED_MEAL === '1') {
      await handle.db.insert(recipe).values({ userId, name: 'Seeded test oats', portions: 1, ingredientText: '100 g oats' });
    }
    // testUtils mints a signed session without Google. It must never be added to
    // src/auth/auth.ts: this instance exists only inside this e2e script.
    const testAuth = betterAuth({
      ...authOptions(handle.db, readAuthSettings()),
      plugins: [testUtils()],
    });
    const { cookies } = await (await testAuth.$context).test.login({ userId });
    const state = {
      cookies: cookies.map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path,
        expires: c.expires ?? -1,
        httpOnly: c.httpOnly ?? true,
        secure: c.secure ?? false,
        sameSite: c.sameSite ?? 'Lax',
      })),
      origins: [],
    };
    mkdirSync(dirname(statePath), { recursive: true });
    writeFileSync(statePath, JSON.stringify(state, null, 2));
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
