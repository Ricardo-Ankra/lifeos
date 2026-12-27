// LifeOS service worker. Bump CACHE whenever the caching rules below change, or the offline page does.
const CACHE = 'lifeos-v5';
const OFFLINE_URL = '/offline';
const GYM = '/gym';
const READABLE_PAGES = ['/today', '/week', '/progress', '/shop', GYM];
// How long the session screen waits for a weak signal before it opens from its saved copy.
const GYM_WAIT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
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

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheable(response)) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

async function fetchAndSave(request) {
  const response = await fetch(request);
  if (isCacheable(response)) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

async function pageNetworkFirst(request) {
  try {
    return await fetchAndSave(request);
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

// In a gym the signal is often too weak to answer but not gone, so the session screen does not wait
// for the network to fail. Only the plain address is saved: its copy also answers `?fix=`, which the
// screen reads for itself.
async function gymPage(event) {
  const { request } = event;
  const saved = () => caches.match(request, { ignoreSearch: true });
  const network = new URL(request.url).search ? fetch(request) : fetchAndSave(request);
  // An answer that comes too late for this visit is still saved for the next one.
  event.waitUntil(network.catch(() => {}));
  const savedAfterWait = new Promise((resolve) => setTimeout(resolve, GYM_WAIT_MS))
    .then(saved)
    .then((copy) => copy || network);
  try {
    return await Promise.race([network, savedAfterWait]);
  } catch {
    return (await saved()) || (await caches.match(OFFLINE_URL));
  }
}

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
  return url.pathname === GYM ? gymPage(event) : pageNetworkFirst(request);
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
