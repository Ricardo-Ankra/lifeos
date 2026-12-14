import { drizzle } from 'drizzle-orm/node-postgres';
import type { Db } from '@/db/client';
import { createAuth } from './auth';

// Schema-generation instance for the Better Auth CLI only. drizzle.mock() never
// opens a connection. Regenerate the schema with:
//   npx auth@latest generate --config src/auth/cli-config.ts --output src/db/auth-schema.ts -y
export const auth = createAuth(drizzle.mock() as unknown as Db);
