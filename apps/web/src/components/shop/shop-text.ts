import { formatLogDay, localDay, localMinutes } from '@/domain/dates';
import { formatQuantity, formatRand } from '@/domain/shopping';
import type { PackSize } from '@/shops/woolworths/parse';

/** Plain text for the Shop tab, kept apart from the components so it can be tested. */

const DAY_MS = 86_400_000;
const OLD_REFRESH_MS = 3 * DAY_MS;

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The header's price line: the time of today's refresh, else the day of the last one, in the
 * warning colour once it is more than 3 days old. Nothing before the first refresh.
 */
export function priceAgeNote(lastRefresh: Date | null, now: Date): { text: string; warn: boolean } | null {
  if (!lastRefresh) return null;
  if (localDay(lastRefresh) === localDay(now)) {
    const minutes = localMinutes(lastRefresh);
    return { text: `Woolworths prices ${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)} today`, warn: false };
  }
  return {
    text: `Prices last updated ${formatLogDay(localDay(lastRefresh))}.`,
    warn: now.getTime() - lastRefresh.getTime() > OLD_REFRESH_MS,
  };
}

/** "Total R1,410.00 · 3 lines not priced". */
export function totalText(totalCents: number, notPriced: number): string {
  const total = `Total ${formatRand(totalCents)}`;
  if (notPriced === 0) return total;
  return `${total} · ${notPriced} ${notPriced === 1 ? 'line' : 'lines'} not priced`;
}

/** "2 × Rolled Oats 1 kg". */
export function pickText(count: number, productName: string): string {
  return `${count} × ${productName}`;
}

/** An ingredient name as a line heading: "rolled oats" becomes "Rolled oats". */
export function lineName(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** "1 kg", "pack of 6", or "about 500 g" for a product priced by weight. */
export function packText(pack: PackSize | null): string | null {
  if (!pack) return null;
  if (pack.unit === 'each') return `pack of ${formatQuantity(pack.amount, 'each')}`;
  const size = formatQuantity(pack.amount, pack.unit);
  return pack.soldByWeight ? `about ${size}` : size;
}

/** The day a price was checked, or null when it was checked today (or never). */
export function checkedText(checkedAt: Date | null, now: Date): string | null {
  if (!checkedAt || localDay(checkedAt) === localDay(now)) return null;
  return formatLogDay(localDay(checkedAt));
}

type Priced = { priceCents: number | null; wasPriceCents: number | null; onSpecial: boolean };

/**
 * What the picks would cost without their specials, or null when none is on special. Compared
 * with the line's price, so packs not on special count at their own price.
 */
export function wasPriceCents(picks: { product: Priced; count: number }[]): number | null {
  if (!picks.some((p) => p.product.onSpecial && p.product.wasPriceCents !== null)) return null;
  return picks.reduce((sum, { product, count }) => {
    const each = product.onSpecial && product.wasPriceCents !== null ? product.wasPriceCents : (product.priceCents ?? 0);
    return sum + each * count;
  }, 0);
}
