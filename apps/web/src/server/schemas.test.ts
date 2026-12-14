import { describe, expect, it } from 'vitest';
import { dayTooFarAhead } from './schemas';

describe('dayTooFarAhead', () => {
  it('allows up to 7 days after the log day', () => {
    const wed = new Date('2026-12-16T13:00:00Z');
    expect(dayTooFarAhead('2026-12-23', wed)).toBe(false);
    expect(dayTooFarAhead('2026-12-24', wed)).toBe(true);
  });

  it('measures from the log day, not the calendar day, between 00:00 and 04:00', () => {
    const thuNight = new Date('2026-12-16T23:00:00Z'); // Thu 01:00 local, log day Wed
    expect(dayTooFarAhead('2026-12-23', thuNight)).toBe(false);
    expect(dayTooFarAhead('2026-12-24', thuNight)).toBe(true);
  });
});
