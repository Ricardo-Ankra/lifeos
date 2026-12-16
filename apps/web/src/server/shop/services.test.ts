import { beforeEach, describe, expect, it, vi } from 'vitest';

// The real client, built by services.ts, with its network, clock and sleep replaced so two
// actions in a row can be watched without touching the live site.
const net = vi.hoisted(() => ({ calls: [] as string[], sleeps: [] as number[], now: 0 }));

vi.mock('@/shops/woolworths/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/shops/woolworths/client')>();
  const { readFileSync: read } = await import('node:fs');
  const { join: joinPath } = await import('node:path');
  const fixtures = joinPath(process.cwd(), 'src', 'shops', 'woolworths', 'fixtures');
  const robotsText = read(joinPath(fixtures, 'woolworths-robots.txt'), 'utf8');
  const oats = JSON.parse(read(joinPath(fixtures, 'woolworths-category-state.json'), 'utf8'));
  const page = `<script>window.__INITIAL_STATE__ = ${JSON.stringify({ plpReducer: { data: { response: oats } } })};</script>`;
  return {
    ...real,
    createWoolworthsClient: () =>
      real.createWoolworthsClient({
        fetch: (async (input: RequestInfo | URL) => {
          const url = String(input);
          net.calls.push(url);
          return new Response(url.endsWith('/robots.txt') ? robotsText : page);
        }) as typeof fetch,
        sleep: async (ms) => {
          net.sleeps.push(ms);
          net.now += ms;
        },
        random: () => 0,
        now: () => net.now,
      }),
  };
});

const env = (vars: Record<string, string> = {}) => ({ NODE_ENV: 'test', ...vars }) as NodeJS.ProcessEnv;

describe('getShopServices', () => {
  beforeEach(() => {
    vi.resetModules();
    net.calls.length = 0;
    net.sleeps.length = 0;
    net.now = 0;
  });

  const robotsReads = () => net.calls.filter((u) => u.endsWith('/robots.txt')).length;

  it('gives every action the one real client, so the gap and robots carry across actions', async () => {
    const { getShopServices } = await import('./services');
    // Two server actions, one after the other, each asking for its services.
    const first = getShopServices(env());
    await first.client.getCategory('pantry/a');
    const second = getShopServices(env());
    expect(second.client).toBe(first.client);
    await second.client.getCategory('pantry/b');
    expect(robotsReads()).toBe(1);
    expect(net.calls).toHaveLength(3);
    // A gap before every request after the first, including the second action's first one.
    expect(net.sleeps).toEqual([3000, 3000]);
  });

  it('reads robots again once the cached copy is over an hour old', async () => {
    const { getShopServices } = await import('./services');
    await getShopServices(env()).client.getCategory('pantry/a');
    net.now += 3_600_001;
    await getShopServices(env()).client.getCategory('pantry/b');
    expect(robotsReads()).toBe(2);
  });

  it('serves the fakes when asked, and never in production', async () => {
    const { getShopServices } = await import('./services');
    const fake = getShopServices(env({ LIFEOS_FAKE_SHOP: '1' }));
    expect((await fake.client.getFoodCategories()).length).toBeGreaterThan(0);
    expect(() => getShopServices(env({ LIFEOS_FAKE_SHOP: '1', VERCEL_ENV: 'production' }))).toThrow();
    expect(net.calls).toEqual([]);
  });
});
