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
  // What an older version of the worker saved under another name. It goes once this one takes over.
  const older = new Map<string, { body: string; kind: Kind }>();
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
    add: async (path: string) => {
      const response = await fetch(path);
      if (!response.ok) throw new TypeError('Request failed');
      await cache.put(path, response);
    },
  };
  const matchAnywhere = async (key: Asked | string, options?: { ignoreSearch?: boolean }) => {
    const held = older.get(absolute(key));
    return (await match(key, options)) ?? (held && answer(held.body, held.kind));
  };
  const skipWaiting = vi.fn();

  vm.runInNewContext(source, {
    self: {
      location: new URL(`${ORIGIN}/sw.js`),
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      skipWaiting,
    },
    caches: { open: async () => cache, match: matchAnywhere },
    fetch,
    URL,
    // Read on each call, so they are the fake ones.
    setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
  });

  /** Installs the worker, and says how that stands. It takes over from the old one only once `installed`. */
  const install = () => {
    const state = { installed: false, failed: false };
    listeners.get('install')!({
      waitUntil: (work: Promise<unknown>) =>
        void work.then(
          () => (state.installed = true),
          () => (state.failed = true),
        ),
    });
    return state;
  };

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
  const save = (path: string, body: string, cacheOf = saved) =>
    cacheOf.set(`${ORIGIN}${path}`, { body, kind: { ok: true, redirected: false, type: 'basic' } });

  save('/offline', 'offline page');
  return {
    fetch,
    install,
    skipWaiting,
    open,
    ask,
    copyOf,
    save,
    saveInOlder: (path: string, body: string) => save(path, body, older),
    storage,
    savedCount: () => saved.size,
  };
}

const after = (ms: number, response: Answer) => () =>
  new Promise<Answer>((resolve) => setTimeout(() => resolve(response), ms));
const never = () => new Promise<Answer>(() => {});
const noConnection = async () => {
  throw new TypeError('Failed to fetch');
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** The network by address: the worker asks with a path for what it fetches itself, and with a request for a page opened. */
const pathOf = (request: Asked | string) =>
  typeof request === 'string' ? request : request.url.slice(ORIGIN.length);

let worker: ReturnType<typeof startWorker>;
beforeEach(() => {
  vi.useFakeTimers();
  worker = startWorker();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('installing', () => {
  const html = '<script src="/_next/static/chunks/a.js" async=""></script>';
  const file = '/_next/static/chunks/a.js';
  type Network = () => Promise<Answer>;
  const network = (over: Record<string, Network> = {}) =>
    worker.fetch.mockImplementation(async (request) => {
      const path = pathOf(request);
      if (over[path]) return over[path]();
      return answer(path === '/gym' ? html : `new ${path}`);
    });
  beforeEach(() => worker.save('/gym', 'saved'));

  it('saves the offline page, and the session screen with its files', async () => {
    network();
    const worked = worker.install();
    await wait(0);
    expect(worked).toEqual({ installed: true, failed: false });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
    expect(worker.copyOf('/offline')).toBe('new /offline');
    expect(worker.copyOf('/gym')).toBe(html);
    expect(worker.copyOf(file)).toBe(`new ${file}`);
  });

  it.each<[string, Record<string, Network>]>([
    ['cannot be reached', { '/gym': noConnection }],
    ['redirects to sign in', { '/gym': async () => signIn() }],
    ['is an error', { '/gym': async () => answer('error', { ok: false }) }],
    ['misses a file', { [file]: async () => answer('not found', { ok: false }) }],
    ['loses the connection on a file', { [file]: noConnection }],
  ])('goes on, with the old session screen kept, when the new one %s', async (_, over) => {
    network(over);
    const worked = worker.install();
    await wait(0);
    expect(worked).toEqual({ installed: true, failed: false });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
    expect(worker.copyOf('/offline')).toBe('new /offline');
    expect(worker.copyOf('/gym')).toBe('saved');
  });

  it.each([
    ['the session screen', '/gym'],
    ['one of its files', file],
  ])('waits no more than 10 seconds for %s', async (_, path) => {
    network({ [path]: never });
    const worked = worker.install();
    await wait(9999);
    expect(worked.installed).toBe(false);
    await wait(1);
    expect(worked).toEqual({ installed: true, failed: false });
    expect(worker.skipWaiting).toHaveBeenCalledTimes(1);
    expect(worker.copyOf('/gym')).toBe('saved');
  });

  it('goes on when the phone has no room for the session screen', async () => {
    network({
      '/gym': async () => {
        worker.storage.full = true;
        return answer(html);
      },
    });
    const worked = worker.install();
    await wait(0);
    expect(worked).toEqual({ installed: true, failed: false });
    expect(worker.copyOf('/offline')).toBe('new /offline');
    expect(worker.copyOf('/gym')).toBe('saved');
  });

  it('fails without the offline page', async () => {
    network({ '/offline': noConnection });
    const worked = worker.install();
    await wait(10_000);
    expect(worked).toEqual({ installed: false, failed: true });
    expect(worker.skipWaiting).not.toHaveBeenCalled();
  });

  it('saves the files again when only an older cache has them, as that one is about to go', async () => {
    worker.saveInOlder(file, 'old file');
    network();
    worker.install();
    await wait(0);
    expect(worker.copyOf('/gym')).toBe(html);
    expect(worker.copyOf(file)).toBe(`new ${file}`);
  });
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

  describe.each([
    ['a planned session', '/gym?plan=abc&name=Legs'],
    ['a refused session', '/gym?fix=abc'],
  ])('for %s', (_, path) => {
    /** `own` answers the address opened, and `plain` the plain one the worker asks for itself. */
    const site = (own: () => Promise<Answer>, plain: () => Promise<Answer>) =>
      worker.fetch.mockImplementation((request) => (pathOf(request) === '/gym' ? plain() : own()));
    beforeEach(() => worker.save('/gym', 'saved'));

    it('opens from the plain copy on a weak signal, and without one', async () => {
      worker.fetch.mockImplementation(never);
      const slow = worker.open(path);
      await wait(4000);
      expect(slow.body).toBe('saved');

      worker.fetch.mockImplementation(noConnection);
      const offline = worker.open(path);
      await wait(0);
      expect(offline).toEqual({ body: 'saved', kept: 0 });
    });

    it('renews the plain copy behind the answer, and saves nothing of its own', async () => {
      site(after(0, answer('its own')), after(3000, answer('new')));
      const page = worker.open(path);
      await wait(2999);
      expect(page).toEqual({ body: 'its own', kept: 1 });
      expect(worker.copyOf('/gym')).toBe('saved');
      await wait(1);
      expect(page).toEqual({ body: 'its own', kept: 0 });
      expect(worker.copyOf('/gym')).toBe('new');
      expect(worker.copyOf(path)).toBeUndefined();
    });

    it('renews the plain copy also when the answer came too late to be shown', async () => {
      site(after(9000, answer('its own')), async () => answer('new'));
      const page = worker.open(path);
      await wait(9000);
      expect(page).toEqual({ body: 'saved', kept: 0 });
      expect(worker.copyOf('/gym')).toBe('new');
    });

    it.each([
      ['cannot be reached', noConnection],
      ['redirects to sign in', async () => signIn()],
      ['is an error', async () => answer('error', { ok: false })],
    ])('keeps the old copy when the plain one %s', async (_why, plain) => {
      site(after(0, answer('its own')), plain);
      const page = worker.open(path);
      await wait(0);
      expect(page).toEqual({ body: 'its own', kept: 0 });
      expect(worker.copyOf('/gym')).toBe('saved');
    });

    it('asks for nothing more once signed out', async () => {
      site(after(0, redirect()), after(0, answer('new')));
      const page = worker.open(path);
      await wait(0);
      expect(page).toEqual({ body: 'redirect', kept: 0 });
      expect(worker.fetch).toHaveBeenCalledTimes(1);
    });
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
