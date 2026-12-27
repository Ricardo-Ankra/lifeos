import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { migrationsFolder, type Db } from './client';
import { schema } from './schema';

/** Migrating takes over a second, so each test file does it once and every test gets its own copy. */
let migrated: Promise<File | Blob> | null = null;

async function migrateOnce(): Promise<File | Blob> {
  const client = new PGlite();
  await migrate(drizzle(client, { schema }), { migrationsFolder });
  const copy = await client.dumpDataDir('none');
  await client.close();
  return copy;
}

/** Fresh in-memory PGlite with every migration in `drizzle/` applied. */
export async function createTestDb(): Promise<Db> {
  migrated ??= migrateOnce();
  const client = new PGlite({ loadDataDir: await migrated });
  open.push(client);
  await client.waitReady;
  return drizzle(client, { schema });
}

const open: PGlite[] = [];

/** Closes every database made by createTestDb. Call from afterEach. */
export async function closeTestDbs(): Promise<void> {
  await Promise.all(open.splice(0).map((c) => c.close()));
}
