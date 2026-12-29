// LifeOS service worker. Bump CACHE when what is saved may no longer be used, or the offline page changes.
// A new CACHE clears the saved pages too. The session screen is saved again on install, if that works; Today
// needs a connection until next opened with one.
const CACHE = 'lifeos-v5';
const OFFLINE_URL = '/offline';
const TODAY = '/today';
const GYM = '/gym';
const READABLE_PAGES = [TODAY, '/week', '/progress', '/shop', GYM];
// How long Today and the session screen wait on a weak signal before they open from their saved copy.
const WAIT_MS = 4000;
// How long installing waits for the session screen. After that it goes on without, and the old copy stays.
const INSTALL_WAIT_MS = 10_000;

const waited = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Brings the session screen along, as a copy from before may not know the addresses that Today now opens it with.
// Only the offline page is needed to install. A phone installs again only when this file has changed.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .then(() => Promise.race([saveSessionScreen().catch(() => {}), waited(INSTALL_WAIT_MS)]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// Only a plain successful same-origin response is worth keeping. This excludes redirects
// (a signed-out visit redirects to /sign-in) and errors.
function isCacheable(response) {
  return response.ok && !response.redirected && response.type === 'basic';
}

// Looks in this version's cache only: while it installs, an older one is still there, and goes once it is done.
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheable(response)) await cache.put(request, response.clone());
  return response;
}

async function pageNetworkFirst(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request)) || (await sameWeek(request)) || (await caches.match(OFFLINE_URL));
  }
}

// The address field that names the week, on each page that shows one.
const WEEK_PARAM = { '/week': 'start', '/shop': 'week' };

// The Week page holds all seven days of its week and picks the one shown from the address,
// so a saved copy of the same week answers for any day of it. The Shop tab shows one week,
// so a saved copy of that week answers for it too. Same week means the same `start` (Week)
// or `week` (Shop), including none at all (this week, as the page shows it).
async function sameWeek(request) {
  const url = new URL(request.url);
  const param = WEEK_PARAM[url.pathname];
  if (!param) return undefined;
  const week = url.searchParams.get(param);
  const cache = await caches.open(CACHE);
  const saved = await cache.keys(request, { ignoreSearch: true });
  const match = saved.find((key) => new URL(key.url).searchParams.get(param) === week);
  return match && cache.match(match);
}

// Fetches a page and waits for all of it, so one that breaks off halfway counts as no answer.
async function fetchWholePage(request) {
  const response = await fetch(request);
  if (!isCacheable(response)) return { response };
  const copy = response.clone();
  return { response, copy, html: await response.clone().text() };
}

// The addresses in the inline data are written with their & escaped another way than in the tags.
function staticFilesIn(html) {
  const text = html.replace(/&amp;|\\+u0026/g, '&');
  return [...new Set(text.match(/\/_next\/static\/[^"'\\\s<>()]+/g))];
}

// A page that comes late is never drawn, so nothing else has fetched its files, and without them it
// would not run offline. The page is therefore saved last, and the old copy stays if a file is missing.
async function saveWithFiles(request, { copy, html }) {
  await Promise.all(
    staticFilesIn(html).map(async (file) => {
      if (!isCacheable(await cacheFirst(file))) throw new Error(`Not saved: ${file}`);
    }),
  );
  const cache = await caches.open(CACHE);
  await cache.put(request, copy);
}

// Saves the plain session screen, or leaves the old copy when signed out, on an error or without an answer.
async function saveSessionScreen() {
  const whole = await fetchWholePage(GYM);
  if (whole.copy) await saveWithFiles(GYM, whole);
}

// The pages opened from a saved copy, by the id of the page, each with whether a newer one came after all.
const openedFromCopy = new Map();

// In a gym the signal is often too weak to answer but not gone, so the session screen, and Today, where
// the app opens, do not wait for the network to fail. Of the session screen only the plain address is
// saved: its copy also answers `?plan=` and `?fix=`, which the screen reads for itself. The page for such an
// address names it in its data, so the plain one is fetched and saved behind it. An earlier day on Today has
// a copy of its own, which must not answer for today.
async function pageWithinWait(event) {
  const { request } = event;
  const url = new URL(request.url);
  const page = fetchWholePage(request);
  let settled = false;
  const network = page.then(({ response }) => response).finally(() => (settled = true));
  // Apart from the answer: saving neither holds it up nor spoils it, and goes on after it.
  // Newer only once saved: until then, loading the page again could bring the old copy back.
  const newer = page
    .then(async (whole) => {
      if (!whole.copy) return false;
      if (url.search !== '') {
        await saveSessionScreen();
        return false;
      }
      await saveWithFiles(request, whole);
      return true;
    })
    .catch(() => false);
  event.waitUntil(newer);
  const saved = () => caches.match(request, { ignoreSearch: url.pathname === GYM });
  const openFrom = (copy) => {
    openedFromCopy.set(event.resultingClientId, newer);
    return copy;
  };
  const savedAfterWait = waited(WAIT_MS).then(async () => {
    const copy = !settled && (await saved());
    // The network may have answered during the look.
    return copy && !settled ? openFrom(copy) : network;
  });
  try {
    return await Promise.race([network, savedAfterWait]);
  } catch {
    const copy = await saved();
    return copy ? openFrom(copy) : caches.match(OFFLINE_URL);
  }
}

// Today asks once it runs, on a port of its own. The answer is given once: the figures it loads after
// that are fresh, though the page is the same one.
self.addEventListener('message', (event) => {
  if (event.data !== 'from-saved-copy?') return;
  const newer = openedFromCopy.get(event.source.id);
  if (!newer) return;
  openedFromCopy.delete(event.source.id);
  const [port] = event.ports;
  port.postMessage('copy');
  event.waitUntil(newer.then((came) => came && port.postMessage('newer')));
});

async function otherNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    return caches.match(OFFLINE_URL);
  }
}

function answerPage(event, url) {
  const { request } = event;
  // The session screen for an earlier day holds that day's history, so no saved copy can stand in for it.
  const isPastGymDay = url.pathname === GYM && url.searchParams.has('day');
  if (!READABLE_PAGES.includes(url.pathname) || isPastGymDay) return otherNavigation(request);
  const isToday = url.pathname === TODAY && url.search === '';
  return isToday || url.pathname === GYM ? pageWithinWait(event) : pageNetworkFirst(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Server actions and every other write go straight to the network.
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(cacheFirst(request));
  } else if (request.mode === 'navigate') {
    event.respondWith(answerPage(event, url));
  }
  // Anything else, including /api/*, is not intercepted.
});
