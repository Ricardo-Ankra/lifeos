import { describe, expect, it } from 'vitest';
import { consistencyOf, weekCount } from './consistency';
import type { Day } from './dates';

// Today is Wednesday 16 Dec; weeks start 16, 23 and 30 Nov, 7 and 14 Dec.
const times = (day: Day, n: number): Day[] => Array(n).fill(day);
const of = (changes: [Day, number | null][], ...days: Day[][]) =>
  consistencyOf({ changes: changes.map(([weekStart, perWeek]) => ({ weekStart, perWeek })), days: days.flat() }, '2026-12-16');
const three = [times('2026-11-23', 2), times('2026-12-06', 2), times('2026-12-07', 2)]; // 6 Dec is a Sunday

describe('consistencyOf', () => {
  it('counts the current week once it is reached, and does not break on it before', () => {
    expect(of([['2026-11-23', 2]], ...three, times('2026-12-14', 1))).toEqual({ count: 1, target: 2, run: 3, best: 3 });
    expect(of([['2026-11-23', 2]], ...three, times('2026-12-14', 2))).toEqual({ count: 2, target: 2, run: 4, best: 4 });
  });
  it('ends a run at a week that fell short, and keeps the best', () =>
    expect(of([['2026-11-16', 2]], times('2026-11-16', 3), times('2026-11-23', 2), times('2026-11-30', 1), times('2026-12-07', 2)))
      .toEqual({ count: 0, target: 2, run: 1, best: 2 }));
  it('keeps the number a finished week had', () =>
    expect(of([['2026-11-23', 2], ['2026-12-14', 4]], ...three)).toEqual({ count: 0, target: 4, run: 3, best: 3 }));
  it('passes over weeks without a number', () =>
    expect(of([['2026-11-23', 2], ['2026-11-30', null], ['2026-12-07', 3]], times('2026-11-23', 2), times('2026-12-07', 3)))
      .toMatchObject({ run: 2, best: 2 }));
  it('starts at the week a number was first set', () =>
    expect(of([['2026-12-14', 2]], ...three)).toEqual({ count: 0, target: 2, run: 0, best: 0 }));
  it('leaves out a day still to come', () => expect(of([], ['2026-12-16', '2026-12-18']).count).toBe(1));
  it('takes the changes in any order', () =>
    expect(of([['2026-12-14', 4], ['2026-11-23', 2]], ...three)).toEqual({ count: 0, target: 4, run: 3, best: 3 }));
});

describe('weekCount', () => {
  const record = { changes: [{ weekStart: '2026-12-07', perWeek: 3 }], days: ['2026-12-06', '2026-12-07', '2026-12-13', '2026-12-14'] };
  it('counts Monday to Sunday, with the number that week had', () => {
    expect(weekCount(record, '2026-12-07', '2026-12-16')).toEqual({ count: 2, target: 3 });
    expect(weekCount(record, '2026-11-30', '2026-12-16')).toEqual({ count: 1, target: null });
  });
});
