import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/db/client';
import { closeTestDbs, createTestDb } from '@/db/test-db';
import { ingredient, priceRun } from '@/db/schema';
import { fillFibre } from '@/server/fibre-fill';
import { refreshPrices, type RefreshOutcome } from '@/server/shop/refresh';
import { addUser } from '@/server/test-helpers';

const holder = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/db/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db/client')>()),
  getDb: () => holder.db,
}));
// Both call through unless a test says otherwise.
vi.mock('@/server/shop/refresh', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/shop/refresh')>();
  return { ...actual, refreshPrices: vi.fn(actual.refreshPrices) };
});
vi.mock('@/server/fibre-fill', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/fibre-fill')>();
  return { ...actual, fillFibre: vi.fn(actual.fillFibre) };
});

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
    vi.stubEnv('LIFEOS_FAKE_AI', '1');
    vi.mocked(fillFibre).mockClear();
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

  const run = async () => {
    const res = await call({ authorization: `Bearer ${SECRET}` });
    return { status: res.status, body: await res.json() };
  };
  const pricesEnd = (outcome: RefreshOutcome) =>
    vi.mocked(refreshPrices).mockResolvedValueOnce({ runId: 'run', outcome, priced: 0, notFound: 0 });

  it('fills fibre after the prices and answers as before', async () => {
    const userId = await addUser(db, 'owner@example.test');
    const figures = { kcal: 250, proteinG: 5, carbsG: 40, fatG: 8 };
    await db
      .insert(ingredient)
      .values({ userId, name: 'Stew', normName: 'stew', state: 'na', kind: 'generic', ...figures, source: 'estimate' });
    expect(await run()).toEqual({ status: 200, body: { outcome: 'ok', priced: 0, notFound: 0 } });
    // 4 g is what the fake AI says of any food.
    expect((await db.select().from(ingredient))[0]).toMatchObject({ ...figures, fibreG: 4 });
  });

  it.each([
    ['ok', true],
    ['blocked', false],
    ['error', false],
  ] as const)('after a price run that is %s, Woolworths is used: %s', async (outcome, used) => {
    pricesEnd(outcome);
    expect((await run()).body).toEqual({ outcome, priced: 0, notFound: 0 });
    expect(fillFibre).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fillFibre).mock.calls[0][1].shop !== null).toBe(used);
  });

  it('does not fill fibre when the price run was skipped', async () => {
    pricesEnd('skipped');
    expect(await run()).toEqual({ status: 200, body: { outcome: 'skipped', priced: 0, notFound: 0 } });
    expect(fillFibre).not.toHaveBeenCalled();
  });

  it('a failure in it never changes the answer', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(fillFibre).mockRejectedValueOnce(new Error('down'));
    expect(await run()).toEqual({ status: 200, body: { outcome: 'ok', priced: 0, notFound: 0 } });
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('Fibre'));
    spy.mockRestore();
  });
});
