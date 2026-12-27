import { describe, expect, it } from 'vitest';
import { logDayFor, weekStartOf, weekDays, elapsedFraction, ageOn, addDays, localDay, logDayHasChanged, formatLogDay, formatWeekRange, formatLongDay, formatShortWeekday, formatShortDay, formatDate, daysBetween } from './dates';

describe('logDayFor', () => {
  it('keeps 23:59 on the same day', () => {
    expect(logDayFor(new Date('2026-12-14T21:59:00Z'))).toBe('2026-12-14');
  });
  it('moves 00:30 and 03:59 to the previous day', () => {
    expect(logDayFor(new Date('2026-12-14T22:30:00Z'))).toBe('2026-12-14');
    expect(logDayFor(new Date('2026-12-15T01:59:00Z'))).toBe('2026-12-14');
  });
  it('starts the new day at 04:00', () => {
    expect(logDayFor(new Date('2026-12-15T02:00:00Z'))).toBe('2026-12-15');
  });
  it('puts Monday 01:00 into the previous week', () => {
    const day = logDayFor(new Date('2026-12-13T23:00:00Z')); // Mon 14 Dec 01:00 local
    expect(day).toBe('2026-12-13');
    expect(weekStartOf(day)).toBe('2026-12-07');
  });
});

describe('weeks', () => {
  it('finds the Monday', () => {
    expect(weekStartOf('2026-12-14')).toBe('2026-12-14');
    expect(weekStartOf('2026-12-20')).toBe('2026-12-14');
  });
  it('lists seven days across a month end', () => {
    expect(weekDays('2026-12-28')).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
    ]);
  });
  it('adds days', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
});

describe('elapsedFraction', () => {
  it('is 0.5 at local noon', () => {
    expect(elapsedFraction(new Date('2026-12-17T10:00:00Z'), '2026-12-17')).toBe(0.5);
  });
  it('is clamped to 1 for the log day during the 00:00 to 04:00 window', () => {
    expect(elapsedFraction(new Date('2026-12-17T23:00:00Z'), '2026-12-17')).toBe(1);
  });
  it('is 0 for a future day', () => {
    expect(elapsedFraction(new Date('2026-12-17T10:00:00Z'), '2026-12-18')).toBe(0);
  });
});

describe('ageOn and localDay', () => {
  it('counts whole years', () => {
    expect(ageOn('1990-12-15', '2026-12-14')).toBe(35);
    expect(ageOn('1990-12-14', '2026-12-14')).toBe(36);
  });
  it('uses local midnight, not UTC', () => {
    expect(localDay(new Date('2026-12-14T22:30:00Z'))).toBe('2026-12-15');
  });
});

describe('logDayHasChanged', () => {
  it('is false while the log day is the one the page was rendered for', () => {
    expect(logDayHasChanged('2026-12-14', new Date('2026-12-14T10:00:00Z'))).toBe(false);
    expect(logDayHasChanged('2026-12-14', new Date('2026-12-14T23:00:00Z'))).toBe(false); // 01:00 local, still the 14th
  });
  it('is true once 04:00 passes and the next log day starts', () => {
    expect(logDayHasChanged('2026-12-14', new Date('2026-12-15T02:00:00Z'))).toBe(true);
  });
  it('is true when the page is stale by several days', () => {
    expect(logDayHasChanged('2026-12-14', new Date('2026-12-20T10:00:00Z'))).toBe(true);
  });
});

describe('formatLogDay', () => {
  it('names the weekday, date and month', () => {
    expect(formatLogDay('2026-12-13')).toBe('Sunday 13 Dec');
    expect(formatLogDay('2026-12-14')).toBe('Monday 14 Dec');
  });
});

describe('week labels', () => {
  it('names a week by its first and last day', () => {
    expect(formatWeekRange('2026-12-14')).toBe('14 to 20 Dec');
    expect(formatWeekRange('2026-11-30')).toBe('30 Nov to 6 Dec');
    expect(formatWeekRange('2026-12-28')).toBe('28 Dec to 3 Jan');
  });

  it('names a day in full and by its short weekday', () => {
    expect(formatLongDay('2026-12-15')).toBe('Tuesday 15 December');
    expect(formatLongDay('2027-01-03')).toBe('Sunday 3 January');
    expect(formatShortWeekday('2026-12-15')).toBe('Tue');
    expect(formatShortWeekday('2026-12-20')).toBe('Sun');
  });
});

describe('formatShortDay', () => {
  it('names a day by number and month', () => {
    expect(formatShortDay('2026-12-06')).toBe('6 Dec');
    expect(formatShortDay('2026-12-16')).toBe('16 Dec');
  });
});

describe('whole dates', () => {
  it('formats a day with its year', () => {
    expect(formatDate('2027-02-21')).toBe('21 Feb 2027');
    expect(formatDate('2027-01-02')).toBe('2 Jan 2027');
  });
  it('counts days between two days, across a year end', () => {
    expect(daysBetween('2026-12-27', '2027-02-21')).toBe(56);
    expect(daysBetween('2026-12-27', '2026-12-27')).toBe(0);
    expect(daysBetween('2026-12-27', '2026-12-20')).toBe(-7);
  });
});
