import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://lifeos.test';
const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

type Kind = { ok: boolean; redirected: boolean; type: string };
type Answer = Kind & { text(): Promise<string>; clone(): Answer };
type Asked = { url: string; method: string; mode: string };

/** Like a real response, its body can be read once, and it cannot be cloned after that. */
function answer(body: string, over: Partial<Kind> = {}): Answer {
  const kind: Kind = { ok: true, redirected: false, type: 'basic', ...over };
  let read = false;
  const unread = () => {
    if (read) throw new TypeError('Body has already been read');
  };
  return {
    ...kind,
    text: async () => {
      unread();
      read = true;
      return body;
    },
    clone: () => {
      unread();
      return answer(body, kind);
    },
  };
}
// What a page load gets when the server redirects it, as it does once signed out.
const redirect = () => answer('redirect', { ok: false, type: 'opaqueredirect' });
// What it would be had the browser followed the redirect.
const signIn = () => answer('sign in', { redirected: true });

/** The worker in a sandbox: `saved` is its cache by address, and `fetch` is the network. */
function startWorker() {
  const saved = new Map<string, { body: string; kind: Kind }>();
  const storage = { full: false, lookupMs: 0 };
  const fetch = vi.fn<(request: Asked | string) => Promise<Answer>>();
  const listeners = new Map<string, (event: unknown) => void>();

  const absolute = (key: Asked | string) => new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;
  const plain = (url: string) => url.split('?')[0];
  const find = (key: Asked | string, ignoreSearch = false) =>
    [...saved.keys()].filter((url) => (ignoreSearch ? plain(url) === plain(absolute(key)) : url === absolute(key)));
  const match = async (key: Asked | string, options?: { ignoreSearch?: boolean }) => {
    if (storage.lookupMs > 0) await new Promise((resolve) => setTimeout(resolve, storage.lookupMs));
    const held = saved.get(find(key, options?.ignoreSearch)[0]);
    return held && answer(held.body, held.kind);
  };
  const cache = {
    match,
    put: async (key: Asked | string, response: Answer) => {
      const { ok, redirected, type } = response;
      const body = await response.text();
      if (storage.full) throw new DOMException('Full', 'QuotaExceededError');
      saved.set(absolute(key), { body, kind: { ok, redirected, type } });
    },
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

  const ids = new Map<object, string>();
  /** Opens a page. `body` is what it has been answered with so far, and `kept` what the worker stays alive for. */
  let opened = 0;
  const open = (path: string) => {
    const page = { body: null as string | null, kept: 0 };
    ids.set(page, `page-${++opened}`);
    listeners.get('fetch')!({
      request: { url: `${ORIGIN}${path}`, method: 'GET', mode: 'navigate' },
      resultingClientId: ids.get(page),
      respondWith: (response: Promise<Answer>) =>
        void response.then(async (given) => {
          page.body = await given.text();
        }),
      waitUntil: (work: Promise<unknown>) => {
        page.kept += 1;
        void work.then(() => (page.kept -= 1));
      },
    });
    return page;
  };
  /** Asks, as Today does once it runs, whether it came from a saved copy. Gives what the worker has said so far. */
  const ask = (page: object, kept: Promise<unknown>[] = []) => {
    const said: string[] = [];
    listeners.get('message')?.({
      data: 'from-saved-copy?',
      source: { id: ids.get(page) },
      ports: [{ postMessage: (word: string) => said.push(word) }],
      waitUntil: (work: Promise<unknown>) => kept.push(work),
    });
    return said;
  };
  const copyOf = (path: string) => saved.get(`${ORIGIN}${path}`)?.body;
  const save = (path: string, body: string) =>
    saved.set(`${ORIGIN}${path}`, { body, kind: { ok: true, redirected: false, type: 'basic' } });

  save('/offline', 'offline page');
  return { fetch, open, ask, copyOf, save, storage, savedCount: () => saved.size };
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
    ['a followed redirect', signIn(), 'sign in', 'saved'],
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
    ['a followed redirect', signIn(), 'saved'],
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

  describe('with the files the page names', () => {
    const html = `<link rel="stylesheet" href="/_next/static/chunks/a.css?dpl=1&amp;v=2"/>
      <script src="/_next/static/chunks/b.js" async=""></script>
      <script>push([1,"1:HL[\\"/_next/static/media/c.woff2\\"]\\n2:I[\\"/_next/static/chunks/d.js?dpl=1\\\\u0026v=2\\"]"])</script>`;
    const files = [
      '/_next/static/chunks/a.css?dpl=1&v=2',
      '/_next/static/chunks/b.js',
      '/_next/static/media/c.woff2',
      '/_next/static/chunks/d.js?dpl=1&v=2',
    ];
    /** The page after `pageMs`, and each file 1,000 ms after it is asked for, unless `file` says otherwise. */
    const site = (pageMs: number, file: (path: string) => Promise<Answer> = (path) => after(1000, answer(path))()) =>
      worker.fetch.mockImplementation((request) =>
        typeof request === 'string' ? file(request) : after(pageMs, answer(html))(),
      );
    beforeEach(() => worker.save('/gym', 'saved'));

    it.each([
      ['on time', 0, html],
      ['late', 9000, 'saved'],
    ])('a page that comes %s is saved once its files are, and is not held up by them', async (_, ms, shown) => {
      site(ms);
      const page = worker.open('/gym');
      await wait(ms + 999);
      expect(page).toEqual({ body: shown, kept: 1 });
      expect(worker.copyOf('/gym')).toBe('saved');
      await wait(1);
      expect(page.kept).toBe(0);
      expect(worker.copyOf('/gym')).toBe(html);
      expect(files.map(worker.copyOf)).toEqual(files);
    });

    it.each([
      ['cannot be reached', noConnection],
      ['is not there', async () => answer('not found', { ok: false })],
    ])('the old copy stays when a file %s', async (_, missing) => {
      for (const ms of [0, 9000]) {
        site(ms, (path) => (path === files[3] ? missing() : after(0, answer(path))()));
        const page = worker.open('/gym');
        await wait(10_000);
        expect(page).toEqual({ body: ms === 0 ? html : 'saved', kept: 0 });
        expect(worker.copyOf('/gym')).toBe('saved');
      }
    });

    it('a file already saved is not fetched again', async () => {
      for (const file of files) worker.save(file, file);
      site(0);
      worker.open('/gym');
      await wait(0);
      expect(worker.copyOf('/gym')).toBe(html);
      expect(worker.fetch).toHaveBeenCalledTimes(1);
    });
  });

  it('shows the page when the phone is too full to save it', async () => {
    worker.save('/gym', 'saved');
    worker.storage.full = true;
    worker.fetch.mockImplementation(after(0, answer('new')));
    const page = worker.open('/gym');
    await wait(0);
    expect(page).toEqual({ body: 'new', kept: 0 });
    expect(worker.copyOf('/gym')).toBe('saved');
  });

  it('opens from the saved copy when the connection goes halfway through the page', async () => {
    worker.save('/gym', 'saved');
    const cut: Answer = { ...answer(''), text: noConnection, clone: () => cut };
    worker.fetch.mockImplementation(after(0, cut));
    const page = worker.open('/gym');
    await wait(0);
    expect(page.body).toBe('saved');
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

describe('Today', () => {
  it('answers from the saved copy after 4 seconds, and saves the page that comes late', async () => {
    worker.save('/today', 'saved');
    worker.fetch.mockImplementation(after(9000, answer('new')));
    const page = worker.open('/today');
    await wait(3999);
    expect(page.body).toBeNull();
    await wait(1);
    expect(page.body).toBe('saved');
    await wait(5000);
    expect(page).toEqual({ body: 'saved', kept: 0 });
    expect(worker.copyOf('/today')).toBe('new');
  });

  it('is never answered with the saved copy of an earlier day', async () => {
    worker.save('/today?day=2026-12-20', 'an earlier day');
    worker.fetch.mockImplementation(after(9000, answer('new')));
    const slow = worker.open('/today');
    await wait(8999);
    expect(slow.body).toBeNull();
    await wait(1);
    expect(slow.body).toBe('new');
  });

  it('hears that it is a saved copy, and that a newer page has come once that is saved', async () => {
    worker.save('/today', 'saved');
    worker.fetch.mockImplementation(after(9000, answer('new')));
    const page = worker.open('/today');
    await wait(4500);
    const kept: Promise<unknown>[] = [];
    const said = worker.ask(page, kept);
    expect(said).toEqual(['copy']);
    // The browser may stop a worker that asks for no time, and then the page would never hear.
    expect(kept).toHaveLength(1);
    await wait(4499);
    expect(said).toEqual(['copy']);
    await wait(1);
    expect(said).toEqual(['copy', 'newer']);
    expect(worker.copyOf('/today')).toBe('new');
  });

  it('hears of a newer page that came before it could ask', async () => {
    worker.save('/today', 'saved');
    worker.fetch.mockImplementation(after(4100, answer('new')));
    const page = worker.open('/today');
    await wait(5000);
    const said = worker.ask(page);
    await wait(0);
    expect(said).toEqual(['copy', 'newer']);
  });

  it('hears of no newer page when that could not be saved, as a reload would bring the old copy again', async () => {
    worker.save('/today', 'saved');
    worker.storage.full = true;
    worker.fetch.mockImplementation(after(5000, answer('new')));
    const page = worker.open('/today');
    await wait(5000);
    const said = worker.ask(page);
    await wait(0);
    expect(said).toEqual(['copy']);
  });

  it('is not called a saved copy when the network answers while the copy is being looked up', async () => {
    worker.save('/today', 'saved');
    worker.storage.lookupMs = 50;
    worker.fetch.mockImplementation(after(4020, answer('new')));
    const page = worker.open('/today');
    await wait(5000);
    expect(page.body).toBe('new');
    expect(worker.ask(page)).toEqual([]);
  });

  it.each([
    ['a redirect to sign in', after(5000, redirect())],
    ['an error', after(5000, answer('error', { ok: false }))],
    ['nothing, as the connection goes', () => after(5000, answer(''))().then(noConnection)],
    ['nothing, as there is no connection', noConnection],
  ])('hears only that it is a saved copy when the network gives %s', async (_, network) => {
    worker.save('/today', 'saved');
    worker.fetch.mockImplementation(network);
    const page = worker.open('/today');
    await wait(4000);
    expect(page.body).toBe('saved');
    const said = worker.ask(page);
    await wait(10_000);
    expect(said).toEqual(['copy']);
  });

  it('hears nothing when it came from the network', async () => {
    worker.save('/today', 'saved');
    worker.fetch.mockImplementation(after(3000, answer('new')));
    const page = worker.open('/today');
    await wait(10_000);
    expect(page.body).toBe('new');
    expect(worker.ask(page)).toEqual([]);
  });

  it('is told once, so coming back to Today within the app does not call fresh figures old', async () => {
    worker.save('/today', 'saved');
    worker.fetch.mockImplementation(noConnection);
    const page = worker.open('/today');
    await wait(0);
    expect(worker.ask(page)).toEqual(['copy']);
    await wait(10_000);
    expect(worker.ask(page)).toEqual([]);
  });
});

describe('every other page', () => {
  it.each(['/week', '/progress', '/shop', '/today?day=2026-12-20'])(
    '%s waits for a slow network, and falls back only without a connection',
    async (path) => {
      worker.save(path, 'saved');
      worker.fetch.mockImplementation(after(20_000, answer('new')));
      const slow = worker.open(path);
      await wait(19_999);
      expect(slow.body).toBeNull();
      await wait(1);
      expect(slow.body).toBe('new');
      expect(worker.copyOf(path)).toBe('new');

      worker.fetch.mockImplementation(noConnection);
      const offline = worker.open(path);
      await wait(0);
      expect(offline.body).toBe('new');
    },
  );

  it('Settings is never saved', async () => {
    worker.fetch.mockImplementation(after(0, answer('settings')));
    const page = worker.open('/settings');
    await wait(0);
    expect(page.body).toBe('settings');
    expect(worker.savedCount()).toBe(1);
  });
});
