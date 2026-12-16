import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ShopBlockedError,
  ShopUnavailableError,
  createWoolworthsClient,
  normaliseProductLink,
} from './client';
import { createFakeShopClient } from './client-fake';

const robots = readFileSync(join(__dirname, 'fixtures', 'woolworths-robots.txt'), 'utf8');
const oatsResponse = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'woolworths-category-state.json'), 'utf8'));
const productState = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'woolworths-product-state.json'), 'utf8'));

const pageWith = (state: unknown) => `<html><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script></html>`;
const categoryPage = () => pageWith({ plpReducer: { data: { response: oatsResponse } } });
const OATS_LINK =
  'https://www.woolworths.co.za/prod/Food/Pantry/Breakfast-Cereals-Bars/Porridge-Oats/Rolled-Oats-1-kg/_/A-6009101343263';

type Call = { url: string; init?: RequestInit };

function setup(respond: (url: string) => Response | Promise<Response> = () => new Response(categoryPage())) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const stub = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/robots.txt')) return new Response(robots, { status: 200 });
    return respond(url);
  }) as typeof fetch;
  const client = createWoolworthsClient({
    fetch: stub,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
  });
  return { client, calls, sleeps };
}

const pageCalls = (calls: Call[]) => calls.filter((c) => !c.url.endsWith('/robots.txt'));

describe('woolworths client', () => {
  it('reads robots first and spaces requests', async () => {
    const { client, calls, sleeps } = setup();
    await client.getCategory('pantry/breakfast-cereals-bars/porridge-oats');
    await client.getCategory('/pantry/breakfast-cereals-bars/porridge-oats');
    expect(calls.map((c) => c.url)).toEqual([
      'https://www.woolworths.co.za/robots.txt',
      'https://www.woolworths.co.za/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats',
      'https://www.woolworths.co.za/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats',
    ]);
    expect(sleeps).toEqual([4500, 4500]);
    for (const ms of sleeps) {
      expect(ms).toBeGreaterThanOrEqual(3000);
      expect(ms).toBeLessThanOrEqual(6000);
    }
  });

  it('serialises concurrent callers', async () => {
    let active = 0;
    let peak = 0;
    const { client } = setup(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return new Response(categoryPage());
    });
    await Promise.all([client.getCategory('pantry/a'), client.getCategory('pantry/b'), client.getCategory('pantry/c')]);
    expect(peak).toBe(1);
  });

  it('sends the LifeOS user agent and no cookie', async () => {
    const { client, calls } = setup();
    await client.getCategory('pantry/breakfast-cereals-bars/porridge-oats');
    for (const call of calls) {
      const headers = new Headers(call.init?.headers);
      expect(headers.get('user-agent')).toBe('LifeOS/1.0 (personal price check)');
      expect(headers.get('cookie')).toBeNull();
    }
  });

  it('never requests a disallowed or foreign URL', async () => {
    const { client, calls } = setup();
    const attempts = [
      () => client.getCategory('pantry?page=2'),
      () => client.getCategory('pantry/porridge#top'),
      () => client.getProduct('https://evil.example/prod/x'),
      () => client.getProduct('/prod/x?foo=1'),
      () => client.getProduct('/browse/food-south-africa/pantry'),
      () => client.getCategory('../checkout'),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({ name: 'ShopBlockedError', reason: 'robots' });
    }
    expect(pageCalls(calls)).toHaveLength(0);
  });

  it('refuses a path robots disallows, after reading robots', async () => {
    const { client, calls } = setup();
    await expect(client.getCategory('pantry/x-404')).rejects.toMatchObject({ reason: 'robots' });
    expect(pageCalls(calls)).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });

  it.each([403, 429, 503])('status %i is a block', async (status) => {
    const { client } = setup(() => new Response('no', { status }));
    const err = await client.getCategory('pantry/x').catch((e) => e);
    expect(err).toBeInstanceOf(ShopBlockedError);
    expect(err.reason).toBe(`status ${status}`);
  });

  it('a page without state is a block', async () => {
    const { client } = setup(() => new Response('<html>hello</html>'));
    await expect(client.getCategory('pantry/x')).rejects.toMatchObject({ reason: 'state' });
  });

  it('a network error is unavailable', async () => {
    const { client } = setup(() => {
      throw new TypeError('fetch failed');
    });
    await expect(client.getCategory('pantry/x')).rejects.toBeInstanceOf(ShopUnavailableError);
  });

  it('a 404 or 500 is unavailable', async () => {
    for (const status of [404, 500]) {
      const { client } = setup(() => new Response('x', { status }));
      await expect(client.getCategory('pantry/x')).rejects.toBeInstanceOf(ShopUnavailableError);
    }
  });

  it('carries the HTTP status on an unusable answer', async () => {
    for (const status of [404, 410, 500]) {
      const { client } = setup(() => new Response('x', { status }));
      await expect(client.getCategory('pantry/x')).rejects.toMatchObject({ status });
    }
    const { client } = setup(() => {
      throw new TypeError('fetch failed');
    });
    const err = await client.getCategory('pantry/x').catch((e) => e);
    expect(err.status).toBeUndefined();
  });

  it('sends nothing else when robots cannot be read', async () => {
    const calls: string[] = [];
    const client = createWoolworthsClient({
      fetch: (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response('x', { status: 500 });
      }) as typeof fetch,
      sleep: async () => undefined,
    });
    await expect(client.getCategory('pantry/x')).rejects.toBeInstanceOf(ShopUnavailableError);
    expect(calls).toEqual(['https://www.woolworths.co.za/robots.txt']);
  });

  it.each([403, 429, 503])('status %i on robots.txt is a block', async (status) => {
    const calls: string[] = [];
    const client = createWoolworthsClient({
      fetch: (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response('no', { status });
      }) as typeof fetch,
      sleep: async () => undefined,
    });
    const err = await client.getCategory('pantry/x').catch((e) => e);
    expect(err).toBeInstanceOf(ShopBlockedError);
    expect(err).toMatchObject({ reason: `status ${status}`, url: 'https://www.woolworths.co.za/robots.txt' });
    expect(calls).toEqual(['https://www.woolworths.co.za/robots.txt']);
  });

  it('keeps robots for an hour, then reads it again', async () => {
    let now = 0;
    const calls: string[] = [];
    const client = createWoolworthsClient({
      fetch: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        return url.endsWith('/robots.txt') ? new Response(robots) : new Response(categoryPage());
      }) as typeof fetch,
      sleep: async () => undefined,
      now: () => now,
    });
    const robotsReads = () => calls.filter((u) => u.endsWith('/robots.txt')).length;
    await client.getCategory('pantry/a');
    now = 59 * 60_000;
    await client.getCategory('pantry/b');
    expect(robotsReads()).toBe(1);
    now = 61 * 60_000;
    await client.getCategory('pantry/c');
    expect(robotsReads()).toBe(2);
    expect(calls).toHaveLength(5);
  });

  it('reads robots again after refreshRules', async () => {
    const { client, calls } = setup();
    await client.getCategory('pantry/a');
    client.refreshRules();
    await client.getCategory('pantry/b');
    expect(calls.map((c) => c.url)).toEqual([
      'https://www.woolworths.co.za/robots.txt',
      'https://www.woolworths.co.za/browse/food-south-africa/pantry/a',
      'https://www.woolworths.co.za/robots.txt',
      'https://www.woolworths.co.za/browse/food-south-africa/pantry/b',
    ]);
  });

  it('reads a category into products', async () => {
    const { client } = setup();
    const { products, total } = await client.getCategory('pantry/breakfast-cereals-bars/porridge-oats');
    expect(products.length).toBeGreaterThan(0);
    expect(total).toBeGreaterThan(0);
  });

  it('reads a product page and builds the product', async () => {
    const { client, calls } = setup(() => new Response(pageWith(productState)));
    const result = await client.getProduct(OATS_LINK);
    expect(result.shopProductId).toBe('6009101343263');
    expect(result.name).toBe('Rolled Oats 1 kg');
    expect(result.per100g).not.toBeNull();
    expect(result.product?.pagePath).toMatch(/^\/prod\/.*A-6009101343263$/);
    expect(result.product?.perKgCents).toBeNull();
    // A product page shows no was-price, special or per-kg, so those stay as stored.
    expect(result.product?.detailsUnknown).toBe(true);
    expect(pageCalls(calls)[0].url).toBe(OATS_LINK);
  });

  it('an unusable product state is a block', async () => {
    const { client } = setup(() => new Response(pageWith({ pdp: {} })));
    await expect(client.getProduct(OATS_LINK)).rejects.toMatchObject({ reason: 'state' });
  });

  it('reads the food sitemap, checked against robots', async () => {
    const calls: string[] = [];
    const client = createWoolworthsClient({
      fetch: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('/robots.txt')) return new Response(robots);
        return new Response(
          '<urlset><url><loc>https://www.woolworths.co.za/browse/food-south-africa/pantry/oats</loc></url></urlset>',
        );
      }) as typeof fetch,
      sleep: async () => undefined,
    });
    expect(await client.getFoodCategories()).toEqual(['/browse/food-south-africa/pantry/oats']);
    expect(calls).toEqual([
      'https://www.woolworths.co.za/robots.txt',
      'https://content.woolworthsstatic.co.za/sitemap/food.xml',
    ]);
  });
});

describe('path characters', () => {
  it.each([
    '/prod/Food/Pantry/Milk-1.5-L/_/A-123',
    "/prod/Food/Pantry/Ben's-Pasta/_/A-123",
    '/prod/Food/Pantry/Mac%20%26-Cheese/_/A-123',
    '/prod/Food/Pantry/Soup-(Tin)-410-g/_/A-123',
  ])('fetches %s', async (path) => {
    const { client, calls } = setup(() => new Response(pageWith(productState)));
    await client.getProduct(path);
    expect(pageCalls(calls).map((c) => c.url)).toEqual([`https://www.woolworths.co.za${path}`]);
  });

  it('fetches a dotted category slug', async () => {
    const { client, calls } = setup();
    await client.getCategory('milk-dairy-eggs/milk-1.5-l');
    expect(pageCalls(calls)).toHaveLength(1);
  });

  it.each(['/prod/a/../b', '/prod/a/%2e%2e/b', '/prod/a\\b', '/prod/a b/c', '/prod/a%0Ab', '/prod/a%zz', '/prod/a//b'])(
    'refuses %s before any fetch',
    async (path) => {
      const { client, calls } = setup();
      await expect(client.getProduct(path)).rejects.toMatchObject({ reason: 'robots' });
      expect(calls).toHaveLength(0);
    },
  );
});

describe('redirects', () => {
  const from = 'https://www.woolworths.co.za/prod/Food/Old/_/A-6009101343263';
  const to = 'https://www.woolworths.co.za/prod/Food/New/_/A-6009101343263';
  const redirect = (location: string | null, status = 301) =>
    new Response(null, { status, headers: location ? { location } : {} });

  it('follows a 301 between product paths, with a gap, and reports the new path', async () => {
    const { client, calls, sleeps } = setup((url) =>
      url === from ? redirect('/prod/Food/New/_/A-6009101343263') : new Response(pageWith(productState)),
    );
    const result = await client.getProduct(from);
    expect(pageCalls(calls).map((c) => c.url)).toEqual([from, to]);
    expect(sleeps).toHaveLength(2);
    expect(result.product?.pagePath).toBe('/prod/Food/New/_/A-6009101343263');
  });

  it('a redirect to another host is unavailable and never fetched', async () => {
    const { client, calls } = setup(() => redirect('https://evil.example/prod/x'));
    await expect(client.getProduct(from)).rejects.toBeInstanceOf(ShopUnavailableError);
    expect(calls.some((c) => c.url.includes('evil.example'))).toBe(false);
  });

  it('a redirect to a URL with a query is unavailable', async () => {
    const { client, calls } = setup(() => redirect('/prod/Food/New/_/A-1?x=1', 302));
    await expect(client.getProduct(from)).rejects.toBeInstanceOf(ShopUnavailableError);
    expect(pageCalls(calls)).toHaveLength(1);
  });

  it('a missing Location is unavailable', async () => {
    const { client } = setup(() => redirect(null));
    await expect(client.getProduct(from)).rejects.toBeInstanceOf(ShopUnavailableError);
  });

  it('three redirects in a row are unavailable', async () => {
    let n = 0;
    const { client, calls } = setup(() => redirect(`/prod/Food/Hop${(n += 1)}/_/A-1`, 308));
    await expect(client.getProduct(from)).rejects.toBeInstanceOf(ShopUnavailableError);
    expect(pageCalls(calls)).toHaveLength(3);
  });
});

describe('normaliseProductLink', () => {
  it('strips query and hash', () => {
    expect(normaliseProductLink(`${OATS_LINK}?foo=1#x`)).toBe(new URL(OATS_LINK).pathname);
  });
  it('rejects other pages and hosts', () => {
    expect(normaliseProductLink('https://www.woolworths.co.za/browse/food-south-africa/pantry')).toBeNull();
    expect(normaliseProductLink('https://example.com/prod/x')).toBeNull();
    expect(normaliseProductLink('not a url')).toBeNull();
  });
});

describe('fake shop client', () => {
  it('serves fixtures by category name', async () => {
    const client = createFakeShopClient();
    expect((await client.getCategory('pantry/porridge-oats')).products.length).toBeGreaterThan(0);
    expect((await client.getCategory('milk-dairy-eggs/eggs')).products.length).toBeGreaterThan(0);
    expect((await client.getCategory('x/unknown')).products).toEqual([]);
    expect(await client.getFoodCategories()).toHaveLength(4);
  });

  it('returns the product fixture for oats and a name only otherwise', async () => {
    const client = createFakeShopClient();
    const oats = await client.getProduct(new URL(OATS_LINK).pathname);
    expect(oats.shopProductId).toBe('6009101343263');
    expect(oats.per100g).not.toBeNull();
    const other = await client.getProduct('/prod/Food/Pantry/Some-Thing-1-kg/_/A-123');
    expect(other.shopProductId).toBe('123');
    expect(other.product).toBeNull();
  });

  it('blocks after the given number of calls, and refreshRules counts as none', async () => {
    const client = createFakeShopClient({ blockAfter: 1 });
    client.refreshRules();
    await client.getCategory('pantry/oats');
    await expect(client.getCategory('pantry/oats')).rejects.toBeInstanceOf(ShopBlockedError);
  });
});
