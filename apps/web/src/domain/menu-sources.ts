import { restaurantKey } from './dish-figures';

export type MenuSource = { url: string; title: string; text: string };

const ENERGY_FIGURE = /\d\s*(?:kj|kcal|cal|calories)\b/i;
const PRICE_WORD = /price/i;
const UPLOAD_SITES = ['scribd.com'];

function parsedUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

const compact = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * True when the first part of the address is the restaurant's name, or the start of what was
 * typed, so "Steers Rosebank" still finds steers.co.za. burger-king-menu.net is not Burger King.
 */
export function isOwnSite(typed: string, source: MenuSource): boolean {
  const url = parsedUrl(source.url);
  if (url === null) return false;
  const label = compact(url.hostname.replace(/^www\./, '').split('.')[0] ?? '');
  if (label === '') return false;
  const words = restaurantKey(typed).split(' ').filter(Boolean);
  return words.some((_, i) => compact(words.slice(0, i + 1).join('')) === label);
}

/**
 * A menu price page, whose figures are often rounded guesses, or a document anyone could upload,
 * from an unknown market and date. No figure from either is used as published.
 */
export function untrustedFigures(source: MenuSource): boolean {
  const url = parsedUrl(source.url);
  if (url !== null && UPLOAD_SITES.some((site) => url.hostname === site || url.hostname.endsWith(`.${site}`))) {
    return true;
  }
  const address = url === null ? source.url : `${url.hostname}${url.pathname}`;
  return PRICE_WORD.test(address) || PRICE_WORD.test(source.title);
}

/** True when the page prints at least one energy figure. */
export function printsFigures(source: MenuSource): boolean {
  return ENERGY_FIGURE.test(source.text);
}

/** A South African address, ending in .za. */
export function isSouthAfrican(source: MenuSource): boolean {
  const url = parsedUrl(source.url);
  return url !== null && /\.za$/.test(url.hostname);
}

function rank(typed: string, source: MenuSource): number {
  if (untrustedFigures(source)) return 5;
  const own = isOwnSite(typed, source);
  const figures = printsFigures(source);
  if (own && figures) return 0;
  if (figures && isSouthAfrican(source)) return 1;
  if (own) return 2;
  if (figures) return 3;
  return 4;
}

/**
 * The results in the order the menu is read from: the restaurant's own site with figures, South
 * African pages with figures, the own site without them, other pages with figures, the rest, and
 * price lists and uploads last. A page with figures from abroad may be for another country's
 * menu. Search order breaks ties.
 */
export function rankSources<T extends MenuSource>(typed: string, results: T[]): T[] {
  return results
    .map((source, i) => ({ source, i, rank: rank(typed, source) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((r) => r.source);
}
