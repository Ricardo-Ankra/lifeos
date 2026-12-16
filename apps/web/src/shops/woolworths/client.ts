import type { Per100g } from '@/domain/nutrition';
import { isAllowed, parseRobots, type RobotsRules } from '../robots';
import {
  extractInitialState,
  parseCategoryState,
  parseFoodSitemap,
  buildProductFromState,
  parseProductState,
  type ParsedProduct,
} from './parse';

export class ShopBlockedError extends Error {
  constructor(
    public url: string,
    public reason: string,
  ) {
    super(`Shop blocked the request (${reason}): ${url}`);
    this.name = 'ShopBlockedError';
  }
}

/** The shop could not be reached, timed out, or answered with an unusable status. */
export class ShopUnavailableError extends Error {
  /** The HTTP status, when the error comes from an unusable status rather than a network failure. */
  status?: number;
  constructor(message = 'The shop is unavailable.', options?: { cause?: unknown; status?: number }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ShopUnavailableError';
    this.status = options?.status;
  }
}

export interface ShopClient {
  getCategory(path: string): Promise<{ products: ParsedProduct[]; total: number }>;
  getProduct(pagePath: string): Promise<{
    shopProductId: string;
    name: string;
    per100g: Per100g | null;
    product: ParsedProduct | null;
  }>;
  getFoodCategories(): Promise<string[]>;
  /** Drops the cached robots.txt rules, so the next request reads them again. */
  refreshRules(): void;
}

const SITE = 'https://www.woolworths.co.za';
const ROBOTS_URL = `${SITE}/robots.txt`;
const SITEMAP_URL = 'https://content.woolworthsstatic.co.za/sitemap/food.xml';
const BROWSE_PREFIX = '/browse/food-south-africa/';
const USER_AGENT = 'LifeOS/1.0 (personal price check)';
const REQUEST_TIMEOUT_MS = 15_000;
/** The robots.txt rules are read again once the cached copy is older than this. */
const ROBOTS_MAX_AGE_MS = 3_600_000;
const BLOCK_STATUSES = new Set([403, 429, 503]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 2;
const SAFE_SEGMENT = /^(?:[A-Za-z0-9\-._~!$&'()*+,;=:@]|%[0-9A-Fa-f]{2})+$/;

/** True for a path (no leading slash) of legal URL characters: no `?`, `#`, backslash, whitespace, control characters or dot segments. */
const SAFE_PATH = {
  test(path: string): boolean {
    const segments = path.replace(/\/$/, '').split('/');
    return segments.every((segment) => {
      if (!SAFE_SEGMENT.test(segment)) return false;
      let decoded: string;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        return false;
      }
      return decoded !== '.' && decoded !== '..' && !/[/\\?#\u0000-\u001f\u007f]/.test(decoded);
    });
  },
};

/** Accepts a Woolworths product link, with or without query or hash, and returns its `/prod/...` path. */
export function normaliseProductLink(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'www.woolworths.co.za') return null;
  if (!url.pathname.startsWith('/prod/') || url.pathname.length <= '/prod/'.length) return null;
  return url.pathname;
}

export function createWoolworthsClient(
  opts: {
    fetch?: typeof fetch;
    sleep?: (ms: number) => Promise<void>;
    random?: () => number;
    /** Milliseconds since the epoch, for the age of the cached robots.txt. */
    now?: () => number;
  } = {},
): ShopClient {
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = opts.random ?? Math.random;

  let rules: RobotsRules | null = null;
  let rulesReadAt = 0;
  let sentAny = false;
  let tail: Promise<unknown> = Promise.resolve();

  /** One call at a time per client, in arrival order, even when callers overlap. */
  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = tail.then(job, job);
    tail = run.catch(() => undefined);
    return run;
  }

  /** Sends one request, after the polite gap that follows any earlier request. Returns status and body. */
  async function send(url: string): Promise<{ status: number; body: string; location: string | null }> {
    if (sentAny) await sleep(3000 + random() * 3000);
    sentAny = true;
    try {
      const res = await doFetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return { status: res.status, body: await res.text(), location: res.headers.get('location') };
    } catch (err) {
      throw new ShopUnavailableError('The shop did not answer.', { cause: err });
    }
  }

  async function loadRules(): Promise<RobotsRules> {
    if (rules && now() - rulesReadAt <= ROBOTS_MAX_AGE_MS) return rules;
    const { status, body } = await send(ROBOTS_URL);
    if (BLOCK_STATUSES.has(status)) throw new ShopBlockedError(ROBOTS_URL, `status ${status}`);
    // No `status` on this error: a refresh reads a 404 or 410 status as a product page that is gone.
    if (status !== 200) throw new ShopUnavailableError(`robots.txt answered ${status}.`);
    rules = parseRobots(body);
    rulesReadAt = now();
    return rules;
  }

  /** A redirect target is only followed when it is a plain browse or product URL without query or hash. */
  function redirectTarget(from: string, location: string | null): string | null {
    if (!location) return null;
    let url: URL;
    try {
      url = new URL(location, from);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.hostname !== 'www.woolworths.co.za') return null;
    if (url.search || url.hash) return null;
    const rest = url.pathname.startsWith(BROWSE_PREFIX)
      ? url.pathname.slice(BROWSE_PREFIX.length)
      : url.pathname.startsWith('/prod/')
        ? url.pathname.slice(1)
        : null;
    if (rest === null || !SAFE_PATH.test(rest)) return null;
    return url.href;
  }

  async function guardedGet(start: string): Promise<{ body: string; finalUrl: string }> {
    const active = await loadRules();
    let url = start;
    for (let hops = 0; ; hops += 1) {
      if (!isAllowed(active, new URL(url).pathname)) {
        if (hops === 0) throw new ShopBlockedError(url, 'robots');
        throw new ShopUnavailableError('The shop redirected somewhere not allowed.');
      }
      const { status, body, location } = await send(url);
      if (BLOCK_STATUSES.has(status)) throw new ShopBlockedError(url, `status ${status}`);
      if (REDIRECT_STATUSES.has(status)) {
        const next = hops < MAX_REDIRECTS ? redirectTarget(url, location) : null;
        if (!next) throw new ShopUnavailableError(`The shop redirected (${status}) somewhere not allowed.`);
        url = next;
        continue;
      }
      if (status < 200 || status >= 300) throw new ShopUnavailableError(`The shop answered ${status}.`, { status });
      return { body, finalUrl: url };
    }
  }

  function refuse(input: string): never {
    throw new ShopBlockedError(input, 'robots');
  }

  function categoryUrl(path: string): string {
    let rest = path.trim();
    if (rest.startsWith(BROWSE_PREFIX)) rest = rest.slice(BROWSE_PREFIX.length);
    rest = rest.replace(/^\/+/, '');
    if (!SAFE_PATH.test(rest)) refuse(path);
    return `${SITE}${BROWSE_PREFIX}${rest}`;
  }

  function productPath(input: string): string {
    const trimmed = input.trim();
    if (/[?#]/.test(trimmed)) refuse(input);
    // Check the text as given: the URL parser would quietly resolve dot segments and flip backslashes.
    const raw = trimmed.startsWith('/') ? trimmed : trimmed.replace(/^https:\/\/www\.woolworths\.co\.za(?=\/)/, '');
    if (!raw.startsWith('/') || !SAFE_PATH.test(raw.slice(1))) refuse(input);
    const normalised = trimmed.startsWith('/prod/') ? normaliseProductLink(`${SITE}${trimmed}`) : normaliseProductLink(trimmed);
    if (!normalised || !SAFE_PATH.test(normalised.slice(1))) refuse(input);
    return normalised;
  }

  return {
    async getCategory(path) {
      const url = categoryUrl(path);
      return enqueue(async () => {
        const { body: html } = await guardedGet(url);
        const state = extractInitialState(html);
        if (state === null) throw new ShopBlockedError(url, 'state');
        return parseCategoryState(state);
      });
    },

    async getProduct(pagePath) {
      const path = productPath(pagePath);
      const url = `${SITE}${path}`;
      return enqueue(async () => {
        const { body: html, finalUrl } = await guardedGet(url);
        const finalPath = new URL(finalUrl).pathname;
        const state = extractInitialState(html);
        if (state === null) throw new ShopBlockedError(finalUrl, 'state');
        const info = parseProductState(state);
        if (!info) throw new ShopBlockedError(finalUrl, 'state');
        const product = buildProductFromState(info, finalPath);
        return { shopProductId: info.shopProductId, name: info.name, per100g: info.per100g, product };
      });
    },

    getFoodCategories() {
      return enqueue(async () => {
        const active = await loadRules();
        if (!isAllowed(active, new URL(SITEMAP_URL).pathname)) throw new ShopBlockedError(SITEMAP_URL, 'robots');
        const { status, body } = await send(SITEMAP_URL);
        if (BLOCK_STATUSES.has(status)) throw new ShopBlockedError(SITEMAP_URL, `status ${status}`);
        if (status < 200 || status >= 300) throw new ShopUnavailableError(`The shop answered ${status}.`, { status });
        return parseFoodSitemap(body);
      });
    },

    refreshRules() {
      rules = null;
    },
  };
}
