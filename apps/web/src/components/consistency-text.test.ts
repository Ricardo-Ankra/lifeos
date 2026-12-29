import { describe, expect, it } from 'vitest';
import { countText, pastWeekCountText, runText, todayConsistencyText } from './consistency-text';

describe('consistency wording', () => {
  it.each([
    [{ count: 2, target: 4 }, '2 of 4 workouts this week'], [{ count: 0, target: 1 }, '0 of 1 workout this week'],
    [{ count: 4, target: 4 }, '4 of 4 workouts this week'], [{ count: 5, target: 4 }, '5 workouts this week, your number is 4'],
    [{ count: 1, target: null }, '1 workout this week'], [{ count: 2, target: null }, '2 workouts this week'],
  ])('%o', (c, text) => expect(countText(c)).toBe(text));

  it.each([
    [0, 0, null, '2 of 4 workouts this week'],
    [0, 6, 'Best: 6 weeks', '2 of 4 workouts this week'],
    [0, 1, 'Best: 1 week', '2 of 4 workouts this week'],
    [1, 1, '1 week so far', '2 of 4 workouts this week · 1 week so far'],
    [1, 6, '1 week so far. Best: 6', '2 of 4 workouts this week · 1 week so far'],
    [3, 6, '3 weeks in a row. Best: 6', '2 of 4 workouts this week · 3 weeks in a row'],
    [3, 3, '3 weeks in a row, your best yet', '2 of 4 workouts this week · 3 weeks in a row, your best yet'],
  ])('a run of %i with a best of %i', (run, best, progress, today) => {
    const c = { count: 2, target: 4, run, best };
    expect([runText(c), todayConsistencyText(c)]).toEqual([progress, today]);
  });

  it('says no run without a number, and nothing on Today without a workout', () => {
    expect(runText({ count: 2, target: null, run: 3, best: 3 })).toBeNull();
    expect(todayConsistencyText({ count: 2, target: null, run: 3, best: 3 })).toBe('2 workouts this week');
    expect(todayConsistencyText({ count: 0, target: null, run: 0, best: 0 })).toBeNull();
  });

  it('words a past week', () => {
    expect(pastWeekCountText({ count: 3, target: 4 })).toBe('3 of 4 workouts');
    expect(pastWeekCountText({ count: 5, target: 4 })).toBe('5 workouts, your number was 4');
    expect(pastWeekCountText({ count: 3, target: null })).toBeNull();
  });
});
