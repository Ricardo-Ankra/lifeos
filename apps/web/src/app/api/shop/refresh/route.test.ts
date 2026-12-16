import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs, createTestDb } from '@/db/test-db';
import { priceRun } from '@/db/schema';

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/client')>()),
  getDb: () => holder.db,
}));

import { POST } from './route';

const SECRET = 'test-secret-value';
const call = (headers: Record<string, string> = {}) =>
  POST(new Request('http://localhost/api/shop/refresh', { method: 'POST', headers }));

describe('POST /api/shop/refresh', () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
    holder.db = db;
    vi.stubEnv('LIFEOS_FAKE_SHOP', '1');
    vi.stubEnv('CRON_SECRET', SECRET);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await closeTestDbs();
  });

  it('answers 401 with no header', async () => {
    expect((await call()).status).toBe(401);
    expect(await db.select().from(priceRun)).toHaveLength(0);
  });

  it('answers 401 with a wrong secret, a wrong scheme or a longer one', async () => {
    for (const value of ['Bearer nope', SECRET, `Basic ${SECRET}`, `Bearer ${SECRET}x`, 'Bearer ']) {
      expect((await call({ authorization: value })).status).toBe(401);
    }
    expect(await db.select().from(priceRun)).toHaveLength(0);
  });

  it('answers 401 when CRON_SECRET is unset or empty, even for a matching header', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call({ authorization: 'Bearer ' })).status).toBe(401);
    expect((await call({ authorization: `Bearer ${SECRET}` })).status).toBe(401);
    vi.stubEnv('CRON_SECRET', undefined);
    expect((await call({ authorization: 'Bearer undefined' })).status).toBe(401);
    expect(await db.select().from(priceRun)).toHaveLength(0);
  });

  it('runs the refresh with the right secret and answers the counts', async () => {
    const res = await call({ authorization: `Bearer ${SECRET}` });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: 'ok', priced: 0, notFound: 0 });
    const [saved] = await db.select().from(priceRun);
    expect(saved).toMatchObject({ kind: 'daily', outcome: 'ok' });
  });
});
