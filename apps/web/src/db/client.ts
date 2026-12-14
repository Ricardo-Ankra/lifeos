import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { schema } from './schema';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export type DbHandle = {
  db: Db;
  driver: 'postgres' | 'pglite';
  migrate: () => Promise<void>;
  close: () => Promise<void>;
};

/** Package root (apps/web), where `drizzle/` and the default `.data/pglite` live. */
export const packageRoot = process.cwd();
export const migrationsFolder = path.join(packageRoot, 'drizzle');
const DEFAULT_PGLITE_DIR = '.data/pglite';

/**
 * Driver selection, shared by getDb() and scripts/migrate.ts:
 * DATABASE_URL -> node-postgres; else PGLITE_DIR -> PGlite there; else outside
 * production -> PGlite at .data/pglite; else throw.
 */
export function openDb(env: NodeJS.ProcessEnv = process.env): DbHandle {
  if (env.DATABASE_URL) {
    const pool = new Pool({ connectionString: env.DATABASE_URL });
    // An idle connection dropped by the server (Neon does this) must not crash the process.
    pool.on('error', (err) => console.error('pg pool error', err));
    const db = drizzlePg(pool, { schema });
    return {
      db,
      driver: 'postgres',
      migrate: () => migratePg(db, { migrationsFolder }),
      close: () => pool.end(),
    };
  }
  const dir = env.PGLITE_DIR || (env.NODE_ENV !== 'production' ? DEFAULT_PGLITE_DIR : '');
  if (!dir) {
    throw new Error(
      'No database configured: set DATABASE_URL (or PGLITE_DIR) when NODE_ENV is production.',
    );
  }
  const dataDir = path.resolve(/*turbopackIgnore: true*/ packageRoot, dir);
  mkdirSync(path.dirname(dataDir), { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  return {
    db,
    driver: 'pglite',
    migrate: () => migratePglite(db, { migrationsFolder }),
    close: () => client.close(),
  };
}

const globalForDb = globalThis as unknown as { __lifeosDb?: DbHandle };

/** Singleton, cached on globalThis so Next dev hot reload never opens PGlite twice. */
export function getDb(): Db {
  globalForDb.__lifeosDb ??= openDb();
  return globalForDb.__lifeosDb.db;
}
