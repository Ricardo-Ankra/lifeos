import { rmSync } from 'node:fs';
import { createOwner } from '../src/auth/create-owner';
import { openDb } from '../src/db/client';
import { assertSafeE2eDir } from '../src/db/e2e-dir';
import { TEST_OWNER } from '../e2e/test-owner';

// Runs before the dev server starts: PGlite file databases are single-process, so the
// database must be fully prepared and closed before the server opens it.
async function main() {
  process.env.DATABASE_URL = '';
  // The directory comes from the Playwright config (argument or E2E_PGLITE_DIR), never from
  // PGLITE_DIR, which may point at real data. The guard refuses anything but our own e2e folders.
  const dir = assertSafeE2eDir(process.argv[2] ?? process.env.E2E_PGLITE_DIR, process.cwd());
  process.env.PGLITE_DIR = dir;
  rmSync(dir, { recursive: true, force: true });
  const handle = openDb();
  try {
    await handle.migrate();
    await createOwner(handle.db, TEST_OWNER.email, TEST_OWNER.password, TEST_OWNER.name);
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
