import { describe, expect, it } from 'vitest';
import { checkedText, lineName, packText, pickText, priceAgeNote, totalText, wasPriceCents } from './shop-text';

// Wednesday 16 Dec 2026, 10:00 in Johannesburg.
const NOW = new Date('2026-12-16T08:00:00Z');
const DAY_MS = 86_400_000;

describe('priceAgeNote', () => {
  it('shows nothing before the first refresh', () => {
    expect(priceAgeNote(null, NOW)).toBeNull();
  });

  it("gives today's refresh time in Johannesburg", () => {
    expect(priceAgeNote(new Date('2026-12-16T04:04:00Z'), NOW)).toEqual({
      text: 'Woolworths prices 06:04 today',
      warn: false,
    });
  });

  it('names the day of an older refresh, plainly up to 3 days', () => {
    // 23:30 on Monday 14 Dec in Johannesburg, 2 days and a bit before NOW.
    expect(priceAgeNote(new Date('2026-12-14T21:30:00Z'), NOW)).toEqual({
      text: 'Prices last updated Monday 14 Dec.',
      warn: false,
    });
    expect(priceAgeNote(new Date(NOW.getTime() - 3 * DAY_MS), NOW)?.warn).toBe(false);
  });

  it('warns once the refresh is more than 3 days old', () => {
    expect(priceAgeNote(new Date(NOW.getTime() - 3 * DAY_MS - 60_000), NOW)).toEqual({
      text: 'Prices last updated Sunday 13 Dec.',
      warn: true,
    });
  });
});

describe('totalText', () => {
  it('gives the total alone when every line is priced', () => {
    expect(totalText(141_000, 0)).toBe('Total R1,410.00');
  });

  it('counts the lines not priced', () => {
    expect(totalText(0, 1)).toBe('Total R0.00 · 1 line not priced');
    expect(totalText(4799, 3)).toBe('Total R47.99 · 3 lines not priced');
  });
});

describe('line parts', () => {
  it('writes picks and names', () => {
    expect(pickText(2, 'Rolled Oats 1 kg')).toBe('2 × Rolled Oats 1 kg');
    expect(lineName('rolled oats')).toBe('Rolled oats');
    expect(lineName('')).toBe('');
  });

  it('writes pack sizes', () => {
    expect(packText({ amount: 1000, unit: 'g', soldByWeight: false })).toBe('1 kg');
    expect(packText({ amount: 6, unit: 'each', soldByWeight: false })).toBe('pack of 6');
    expect(packText({ amount: 500, unit: 'g', soldByWeight: true })).toBe('about 500 g');
    expect(packText(null)).toBeNull();
  });

  it('dates a price only when it was not checked today', () => {
    expect(checkedText(new Date('2026-12-16T04:00:00Z'), NOW)).toBeNull();
    expect(checkedText(new Date('2026-12-15T04:00:00Z'), NOW)).toBe('Tuesday 15 Dec');
    expect(checkedText(null, NOW)).toBeNull();
  });

  it('adds up the was-price of picks on special, at the full price for the rest', () => {
    const special = { priceCents: 4000, wasPriceCents: 5000, onSpecial: true };
    const plain = { priceCents: 3000, wasPriceCents: null, onSpecial: false };
    expect(
      wasPriceCents([
        { product: special, count: 2 },
        { product: plain, count: 1 },
      ]),
    ).toBe(13_000);
    expect(wasPriceCents([{ product: plain, count: 2 }])).toBeNull();
  });
});
