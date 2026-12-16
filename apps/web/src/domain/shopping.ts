export type PackOption = {
  productId: string;
  /** Grams, ml or items, already converted to the line's unit. */
  amount: number;
  priceCents: number | null;
  soldByWeight: boolean;
};

export type PackPick = { productId: string; count: number };

export type PackChoice = {
  picks: PackPick[];
  priceCents: number;
  covered: number;
  estimate: boolean;
};

type Usable = { productId: string; amount: number; units: number; priceCents: number; soldByWeight: boolean };

function gcd(a: number, b: number): number {
  let x = a;
  let y = b;
  while (y > 0) {
    [x, y] = [y, x % y];
  }
  return x;
}

/**
 * Cheapest multiset of priced options whose total amount is at least `needed`.
 * Ties: lower price, then fewer packs, then smaller total amount bought.
 */
export function bestPacks(needed: number, options: PackOption[]): PackChoice | null {
  const usable: Usable[] = [];
  for (const o of options) {
    if (o.priceCents === null) continue;
    if (!Number.isFinite(o.amount) || o.amount <= 0) continue;
    usable.push({
      productId: o.productId,
      amount: o.amount,
      units: Math.max(1, Math.round(o.amount)),
      priceCents: o.priceCents,
      soldByWeight: o.soldByWeight,
    });
  }
  if (usable.length === 0) return null;
  if (!(needed > 0)) return { picks: [], priceCents: 0, covered: 0, estimate: false };

  const step = Math.max(1, usable.map((u) => u.units).reduce(gcd));
  const target = Math.ceil(needed / step);

  // best[j]: cheapest way to cover at least j steps (capped at target).
  const price = new Array<number>(target + 1).fill(0);
  const packs = new Array<number>(target + 1).fill(0);
  const covered = new Array<number>(target + 1).fill(0);
  const choice = new Array<number>(target + 1).fill(-1);

  for (let j = 1; j <= target; j++) {
    let bp = Infinity;
    let bk = Infinity;
    let bc = Infinity;
    let bi = -1;
    for (let i = 0; i < usable.length; i++) {
      const u = usable[i];
      const prev = Math.max(0, j - u.units / step);
      const p = price[prev] + u.priceCents;
      const k = packs[prev] + 1;
      const c = covered[prev] + u.amount;
      if (p < bp || (p === bp && (k < bk || (k === bk && c < bc)))) {
        bp = p;
        bk = k;
        bc = c;
        bi = i;
      }
    }
    price[j] = bp;
    packs[j] = bk;
    covered[j] = bc;
    choice[j] = bi;
  }

  const counts = new Map<string, number>();
  let estimate = false;
  for (let j = target; j > 0; ) {
    const u = usable[choice[j]];
    counts.set(u.productId, (counts.get(u.productId) ?? 0) + 1);
    if (u.soldByWeight) estimate = true;
    j = Math.max(0, j - u.units / step);
  }
  const picks = [...counts.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([productId, count]) => ({ productId, count }));
  return { picks, priceCents: price[target], covered: covered[target], estimate };
}

export function scaledGrams(lineGrams: number, eaterFactors: number[], portions: number): number {
  return (lineGrams * eaterFactors.reduce((s, f) => s + f, 0)) / portions;
}

export function rawGrams(cookedGrams: number, rawPer100Cooked: number): number {
  return (cookedGrams * rawPer100Cooked) / 100;
}

const COUNT_UNITS = new Set(['', 'each', 'whole', 'large', 'medium', 'small']);

export function gramsPerItemFrom(
  lines: { quantity: number | null; unit: string | null; grams: number | null }[],
): number | null {
  const values: number[] = [];
  for (const l of lines) {
    if (l.quantity === null || l.grams === null) continue;
    if (!(l.quantity > 0) || !(l.grams > 0)) continue;
    if (!COUNT_UNITS.has((l.unit ?? '').trim().toLowerCase())) continue;
    values.push(l.grams / l.quantity);
  }
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 === 1 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

export function formatRand(cents: number): string {
  const total = Math.round(Math.abs(cents));
  const rand = Math.floor(total / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rest = (total % 100).toString().padStart(2, '0');
  return `${cents < 0 && total > 0 ? '-' : ''}R${rand}.${rest}`;
}

function trimmed(value: number): string {
  return String(Number(value.toFixed(2)));
}

export function formatQuantity(amount: number, unit: 'g' | 'ml' | 'each'): string {
  if (unit === 'each') return String(Math.ceil(amount - 1e-9));
  const whole = Math.round(amount);
  if (whole >= 1000) return `${trimmed(amount / 1000)} ${unit === 'g' ? 'kg' : 'L'}`;
  return `${whole} ${unit}`;
}
