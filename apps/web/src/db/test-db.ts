import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { migrationsFolder, type Db } from './client';
import { schema } from './schema';

/** Fresh in-memory PGlite with every migration in `drizzle/` applied. */
export async function createTestDb(): Promise<Db> {
  const client = new PGlite();
  open.push(client);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return db;
}

const open: PGlite[] = [];

/** Closes every database made by createTestDb. Call from afterEach. */
export async function closeTestDbs(): Promise<void> {
  await Promise.all(open.splice(0).map((c) => c.close()));
}
