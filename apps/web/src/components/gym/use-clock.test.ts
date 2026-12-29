import { describe, expect, it } from 'vitest';
import { laterDay } from './use-clock';

describe('laterDay', () => {
  it.each([
    ['a page drawn today', '2026-12-16', '2026-12-16', '2026-12-16'],
    ['a copy drawn yesterday and opened this morning', '2026-12-15', '2026-12-16', '2026-12-16'],
    ['a copy from last year', '2026-12-31', '2027-01-02', '2027-01-02'],
    ['a phone whose clock is behind the server’s', '2026-12-16', '2026-12-15', '2026-12-16'],
    ['the server render, which has no phone clock', '2026-12-15', null, '2026-12-15'],
  ])('for %s', (_name, drawn, now, day) => expect(laterDay(drawn, now)).toBe(day));
});
