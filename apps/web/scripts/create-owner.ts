import { loadEnvConfig } from '@next/env';
import { createOwner } from '../src/auth/create-owner';
import { openDb } from '../src/db/client';

// Load .env.local etc. from apps/web; variables already set in the shell win.
loadEnvConfig(process.cwd());

async function main() {
  const email = process.env.OWNER_EMAIL;
  const password = process.env.OWNER_PASSWORD;
  if (!email || !password) {
    throw new Error('Set OWNER_EMAIL and OWNER_PASSWORD (and optionally OWNER_NAME).');
  }
  const handle = openDb();
  try {
    await handle.migrate();
    const { userId } = await createOwner(handle.db, email, password, process.env.OWNER_NAME || 'Owner');
    console.log(`Owner created (${email}), id ${userId}.`);
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
