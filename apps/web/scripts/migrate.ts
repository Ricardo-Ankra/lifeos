import { loadEnvConfig } from '@next/env';
import { openDb } from '../src/db/client';

// Load .env.local etc. from apps/web; variables already set in the shell win.
loadEnvConfig(process.cwd());

async function main() {
  const handle = openDb();
  try {
    await handle.migrate();
    console.log(`Migrations applied (${handle.driver}).`);
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
