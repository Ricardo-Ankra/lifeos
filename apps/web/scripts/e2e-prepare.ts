import { rmSync } from 'node:fs';
import path from 'node:path';
import { createOwner } from '../src/auth/create-owner';
import { openDb } from '../src/db/client';
import { E2E_PGLITE_DIR, TEST_OWNER } from '../e2e/test-owner';

// Runs before the dev server starts: PGlite file databases are single-process, so the
// database must be fully prepared and closed before the server opens it.
async function main() {
  process.env.DATABASE_URL = '';
  process.env.PGLITE_DIR ||= E2E_PGLITE_DIR;
  rmSync(path.resolve(process.cwd(), process.env.PGLITE_DIR), { recursive: true, force: true });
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
