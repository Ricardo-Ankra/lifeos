import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://lifeos.test';
const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

type Answer = { body: string; ok: boolean; redirected: boolean; type: string; clone(): Answer };
type Asked = { url: string; method: string; mode: string };

function answer(body: string, over: Partial<Pick<Answer, 'ok' | 'type'>> = {}): Answer {
  const made: Answer = { body, ok: true, redirected: false, type: 'basic', ...over, clone: () => ({ ...made }) };
  return made;
}
// What a page load gets when the server redirects it, as it does once signed out.
const redirect = () => answer('redirect', { ok: false, type: 'opaqueredirect' });

/** The worker in a sandbox: `saved` is its cache by address, and `fetch` is the network. */
function startWorker() {
  const saved = new Map<string, Answer>();
  const fetch = vi.fn<(request: Asked) => Promise<Answer>>();
  const listeners = new Map<string, (event: unknown) => void>();

  const absolute = (key: Asked | string) => new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;
  const plain = (url: string) => url.split('?')[0];
  const find = (key: Asked | string, ignoreSearch = false) =>
    [...saved.keys()].filter((url) => (ignoreSearch ? plain(url) === plain(absolute(key)) : url === absolute(key)));
  const match = async (key: Asked | string, options?: { ignoreSearch?: boolean }) =>
    saved.get(find(key, options?.ignoreSearch)[0]);
  const cache = {
    match,
    put: async (key: Asked | string, response: Answer) => void saved.set(absolute(key), response),
    keys: async (key: Asked | string, options?: { ignoreSearch?: boolean }) =>
      find(key, options?.ignoreSearch).map((url) => ({ url })),
  };

  vm.runInNewContext(source, {
    self: {
      location: new URL(`${ORIGIN}/sw.js`),
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    },
    caches: { open: async () => cache, match },
    fetch,
    URL,
    // Read on each call, so they are the fake ones.
    setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
  });

  /** Opens a page. `body` is what it has been answered with so far, and `kept` what the worker stays alive for. */
  const open = (path: string) => {
    const page = { body: null as string | null, kept: 0 };
    listeners.get('fetch')!({
      request: { url: `${ORIGIN}${path}`, method: 'GET', mode: 'navigate' },
      respondWith: (response: Promise<Answer>) => void response.then(({ body }) => (page.body = body)),
      waitUntil: (work: Promise<unknown>) => {
        page.kept += 1;
        void work.then(() => (page.kept -= 1));
      },
    });
    return page;
  };
  const copyOf = (path: string) => saved.get(`${ORIGIN}${path}`)?.body;
  const save = (path: string, body: string) => saved.set(`${ORIGIN}${path}`, answer(body));

  save('/offline', 'offline page');
  return { fetch, open, copyOf, save, savedCount: () => saved.size };
}

const after = (ms: number, response: Answer) => () =>
  new Promise<Answer>((resolve) => setTimeout(() => resolve(response), ms));
const never = () => new Promise<Answer>(() => {});
const noConnection = async () => {
  throw new TypeError('Failed to fetch');
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let worker: ReturnType<typeof startWorker>;
beforeEach(() => {
  vi.useFakeTimers();
  worker = startWorker();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the session screen', () => {
  it('comes from the network, and is saved', async () => {
    worker.fetch.mockImplementation(after(0, answer('new')));
    const page = worker.open('/gym');
    await wait(0);
    expect(page.body).toBe('new');
    expect(worker.copyOf('/gym')).toBe('new');
  });

  it('answers from the saved copy when the network has said nothing for 4 seconds', async () => {
    worker.save('/gym', 'saved');
    worker.fetch.mockImplementation(never);
    const page = worker.open('/gym');
    await wait(3999);
    expect(page.body).toBeNull();
    await wait(1);
    expect(page.body).toBe('saved');
  });

  it.each([
    ['a page', answer('new'), 'new', 'new'],
    ['a redirect to sign in', redirect(), 'redirect', 'saved'],
    ['an error', answer('error', { ok: false }), 'error', 'saved'],
  ])('uses %s that comes within 4 seconds', async (_, response, shown, kept) => {
    worker.save('/gym', 'saved');
    worker.fetch.mockImplementation(after(3000, response));
    const page = worker.open('/gym');
    await wait(3000);
    expect(page.body).toBe(shown);
    await wait(5000);
    expect(page.body).toBe(shown);
    expect(worker.copyOf('/gym')).toBe(kept);
  });

  it('waits for the network when there is no saved copy', async () => {
    worker.fetch.mockImplementation(after(12_000, answer('new')));
    const page = worker.open('/gym');
    await wait(10_000);
    expect(page.body).toBeNull();
    await wait(2000);
    expect(page.body).toBe('new');
    expect(worker.copyOf('/gym')).toBe('new');
  });

  it.each([
    ['a page', answer('new'), 'new'],
    ['a redirect to sign in', redirect(), 'saved'],
    ['an error', answer('error', { ok: false }), 'saved'],
  ])('stays alive for %s that comes late, and saves only a page', async (_, response, kept) => {
    worker.save('/gym', 'saved');
    worker.fetch.mockImplementation(after(9000, response));
    const page = worker.open('/gym');
    await wait(8999);
    expect(page).toEqual({ body: 'saved', kept: 1 });
    await wait(1);
    expect(page).toEqual({ body: 'saved', kept: 0 });
    expect(worker.copyOf('/gym')).toBe(kept);
  });

  it('answers from the saved copy at once without a connection, or with the offline page', async () => {
    worker.fetch.mockImplementation(noConnection);
    const first = worker.open('/gym');
    await wait(0);
    expect(first).toEqual({ body: 'offline page', kept: 0 });
    worker.save('/gym', 'saved');
    const second = worker.open('/gym');
    await wait(0);
    expect(second.body).toBe('saved');
  });

  it('shows the offline page when the connection goes after 4 seconds and nothing is saved', async () => {
    worker.fetch.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 6000));
      return noConnection();
    });
    const page = worker.open('/gym');
    await wait(5999);
    expect(page.body).toBeNull();
    await wait(1);
    expect(page.body).toBe('offline page');
  });

  it('opens a refused session from the plain copy, and saves none of its own', async () => {
    worker.save('/gym', 'saved');
    worker.fetch.mockImplementation(never);
    const slow = worker.open('/gym?fix=abc');
    await wait(4000);
    expect(slow.body).toBe('saved');

    worker.fetch.mockImplementation(noConnection);
    const offline = worker.open('/gym?fix=abc');
    await wait(0);
    expect(offline.body).toBe('saved');

    worker.fetch.mockImplementation(after(0, answer('fix')));
    const online = worker.open('/gym?fix=abc');
    await wait(0);
    expect(online.body).toBe('fix');
    expect(worker.copyOf('/gym')).toBe('saved');
    expect(worker.copyOf('/gym?fix=abc')).toBeUndefined();
  });

  it.each(['/gym?day=2026-12-20', '/gym/abc'])('needs a connection for %s', async (path) => {
    worker.save('/gym', 'saved');
    worker.fetch.mockImplementation(after(9000, answer('new')));
    const slow = worker.open(path);
    await wait(8999);
    expect(slow.body).toBeNull();
    await wait(1);
    expect(slow.body).toBe('new');
    expect(worker.copyOf(path)).toBeUndefined();

    worker.fetch.mockImplementation(noConnection);
    const offline = worker.open(path);
    await wait(0);
    expect(offline.body).toBe('offline page');
  });
});

describe('every other page', () => {
  it('Today waits for a slow network, and falls back only without a connection', async () => {
    worker.save('/today', 'saved');
    worker.fetch.mockImplementation(after(20_000, answer('new')));
    const slow = worker.open('/today');
    await wait(19_999);
    expect(slow.body).toBeNull();
    await wait(1);
    expect(slow.body).toBe('new');
    expect(worker.copyOf('/today')).toBe('new');

    worker.fetch.mockImplementation(noConnection);
    const offline = worker.open('/today');
    await wait(0);
    expect(offline.body).toBe('new');
  });

  it('Settings is never saved', async () => {
    worker.fetch.mockImplementation(after(0, answer('settings')));
    const page = worker.open('/settings');
    await wait(0);
    expect(page.body).toBe('settings');
    expect(worker.savedCount()).toBe(1);
  });
});
