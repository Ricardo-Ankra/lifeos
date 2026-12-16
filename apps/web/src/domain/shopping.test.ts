import { describe, expect, it } from 'vitest';
import {
  bestPacks,
  formatQuantity,
  formatRand,
  gramsPerItemFrom,
  rawGrams,
  scaledGrams,
  type PackOption,
} from './shopping';

const opt = (
  productId: string,
  amount: number,
  priceCents: number | null,
  soldByWeight = false,
): PackOption => ({ productId, amount, priceCents, soldByWeight });

describe('bestPacks', () => {
  it('picks 500 g + 1 kg for 1.2 kg', () => {
    const r = bestPacks(1200, [opt('a', 500, 3000), opt('b', 1000, 5000)]);
    expect(r).toEqual({
      picks: [
        { productId: 'a', count: 1 },
        { productId: 'b', count: 1 },
      ],
      priceCents: 8000,
      covered: 1500,
      estimate: false,
    });
  });

  it('prefers 1 x 1 kg over 2 x 500 g at equal price', () => {
    const r = bestPacks(1000, [opt('a', 500, 2500), opt('b', 1000, 5000)]);
    expect(r?.picks).toEqual([{ productId: 'b', count: 1 }]);
    expect(r?.priceCents).toBe(5000);
  });

  it('prefers less overshoot at equal price and pack count', () => {
    const r = bestPacks(1000, [opt('big', 1200, 5000), opt('exact', 1000, 5000)]);
    expect(r?.picks).toEqual([{ productId: 'exact', count: 1 }]);
    expect(r?.covered).toBe(1000);
  });

  it('prices an Avg 900 g product as an estimate', () => {
    const r = bestPacks(1600, [opt('avg', 900, 12554, true)]);
    expect(r).toEqual({
      picks: [{ productId: 'avg', count: 2 }],
      priceCents: 25108,
      covered: 1800,
      estimate: true,
    });
  });

  it('buys one 18-pack for 2.4 items', () => {
    const r = bestPacks(2.4, [opt('eggs', 18, 6000)]);
    expect(r?.picks).toEqual([{ productId: 'eggs', count: 1 }]);
    expect(r?.covered).toBe(18);
  });

  it('returns null when no option has a price and a usable amount', () => {
    expect(bestPacks(100, [opt('a', 500, null)])).toBeNull();
    expect(bestPacks(100, [opt('a', 0, 100), opt('b', NaN, 100), opt('c', -5, 100)])).toBeNull();
    expect(bestPacks(100, [])).toBeNull();
  });

  it('ignores unusable options but uses the rest', () => {
    const r = bestPacks(100, [opt('a', 500, null), opt('b', 250, 900)]);
    expect(r?.picks).toEqual([{ productId: 'b', count: 1 }]);
  });

  it('returns an empty result when nothing is needed', () => {
    const empty = { picks: [], priceCents: 0, covered: 0, estimate: false };
    expect(bestPacks(0, [opt('a', 500, 3000)])).toEqual(empty);
    expect(bestPacks(-3, [opt('a', 500, 3000)])).toEqual(empty);
  });

  it('orders picks by productId', () => {
    const r = bestPacks(1500, [opt('z', 1000, 4000), opt('a', 500, 2000)]);
    expect(r?.picks.map((p) => p.productId)).toEqual(['a', 'z']);
  });

  it('handles a large need with a small step quickly', () => {
    const r = bestPacks(100000, [opt('a', 1, 1), opt('b', 7, 5)]);
    expect(r?.covered).toBeGreaterThanOrEqual(100000);
  });
});

describe('scaledGrams and rawGrams', () => {
  it('scales for the household', () => {
    expect(scaledGrams(100, [1.0, 0.5], 4)).toBe(37.5);
  });
  it('converts cooked to raw', () => {
    expect(rawGrams(300, 35)).toBe(105);
  });
});

describe('gramsPerItemFrom', () => {
  it('gives the median grams per item for count units', () => {
    expect(
      gramsPerItemFrom([
        { quantity: 2, unit: null, grams: 100 },
        { quantity: 3, unit: null, grams: 150 },
      ]),
    ).toBe(50);
  });
  it('is null for a line in cups', () => {
    expect(gramsPerItemFrom([{ quantity: 1, unit: 'cup', grams: 240 }])).toBeNull();
  });
  it('takes the median of an odd and an even set', () => {
    expect(
      gramsPerItemFrom([
        { quantity: 1, unit: 'Large', grams: 60 },
        { quantity: 1, unit: 'each', grams: 50 },
        { quantity: 1, unit: '', grams: 70 },
      ]),
    ).toBe(60);
    expect(
      gramsPerItemFrom([
        { quantity: 1, unit: 'whole', grams: 40 },
        { quantity: 1, unit: 'small', grams: 60 },
      ]),
    ).toBe(50);
  });
  it('skips lines without quantity or grams', () => {
    expect(
      gramsPerItemFrom([
        { quantity: null, unit: null, grams: 50 },
        { quantity: 0, unit: null, grams: 50 },
        { quantity: 2, unit: null, grams: null },
        { quantity: 2, unit: null, grams: 0 },
      ]),
    ).toBeNull();
  });
});

describe('formatRand', () => {
  it('formats cents as rand with comma grouping', () => {
    expect(formatRand(141000)).toBe('R1,410.00');
    expect(formatRand(5)).toBe('R0.05');
    expect(formatRand(1250)).toBe('R12.50');
    expect(formatRand(123456789)).toBe('R1,234,567.89');
    expect(formatRand(0)).toBe('R0.00');
  });
});

describe('formatQuantity', () => {
  it('formats grams and kilograms', () => {
    expect(formatQuantity(1200, 'g')).toBe('1.2 kg');
    expect(formatQuantity(1250, 'g')).toBe('1.25 kg');
    expect(formatQuantity(2000, 'g')).toBe('2 kg');
    expect(formatQuantity(850, 'g')).toBe('850 g');
    expect(formatQuantity(850.4, 'g')).toBe('850 g');
  });
  it('formats millilitres and litres', () => {
    expect(formatQuantity(1500, 'ml')).toBe('1.5 L');
    expect(formatQuantity(330, 'ml')).toBe('330 ml');
  });
  it('rounds items up to whole numbers', () => {
    expect(formatQuantity(18, 'each')).toBe('18');
    expect(formatQuantity(2.4, 'each')).toBe('3');
  });
});
