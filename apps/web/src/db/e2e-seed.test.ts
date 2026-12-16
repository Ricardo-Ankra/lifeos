import { describe, expect, it } from 'vitest';
import { shopSeedDay } from './e2e-seed';

describe('shopSeedDay', () => {
  it("is this week's Monday on any other day", () => {
    // Wednesday 16 Dec 2026, 10:00 in Johannesburg.
    expect(shopSeedDay(new Date('2026-12-16T08:00:00Z'))).toBe('2026-12-14');
    // Sunday 20 Dec 2026, 22:00.
    expect(shopSeedDay(new Date('2026-12-20T20:00:00Z'))).toBe('2026-12-14');
  });

  it('is Tuesday when the log day is Monday, so Today never shows the seeded breakfast', () => {
    // Monday 14 Dec 2026, 07:00 in Johannesburg: before the breakfast slot has passed.
    expect(shopSeedDay(new Date('2026-12-14T05:00:00Z'))).toBe('2026-12-15');
  });

  it('follows the log day, which is still Sunday before 04:00 on Monday', () => {
    // Monday 14 Dec 2026, 02:00 in Johannesburg: the log day is Sunday 13 Dec.
    expect(shopSeedDay(new Date('2026-12-14T00:00:00Z'))).toBe('2026-12-07');
  });
});
