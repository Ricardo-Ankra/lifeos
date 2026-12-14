import { openDb } from '../src/db/client';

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
