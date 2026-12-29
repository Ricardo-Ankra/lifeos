import { describe, expect, it } from 'vitest';
import { distanceText, paceText, readTime, timeText, typedTime } from './timed-text';

describe('typedTime', () => {
  it('fills from the right, as a number pad has no colon', () => {
    const typed = (keys: string) => [...keys].reduce((box, key) => typedTime(box + key), '');
    expect(typed('5')).toBe('0:05');
    expect(typed('45')).toBe('0:45');
    expect(typed('431')).toBe('4:31');
    expect(typed('2431')).toBe('24:31');
    expect(typed('11205')).toBe('1:12:05');
    expect(typed('1000')).toBe('10:00');
  });
  it('takes a whole time at once, and gives way to deleting', () => {
    expect(typedTime('1:12:05')).toBe('1:12:05');
    expect(typedTime('24:3')).toBe('2:43');
    expect(typedTime('0:0')).toBe('');
    expect(typedTime('')).toBe('');
    expect(typedTime('12345678')).toBe('12:34:56');
  });
});

describe('readTime', () => {
  it('reads seconds, and refuses more than 59 in the lower places', () => {
    expect(readTime('24:31')).toBe(1471);
    expect(readTime('1:12:05')).toBe(4325);
    expect(readTime('4:75')).toBeNull();
    expect(readTime('1:60:00')).toBeNull();
    expect(readTime('')).toBeNull();
  });
});

describe('text', () => {
  it('writes times, distances and paces', () => {
    expect(timeText(45)).toBe('0:45');
    expect(timeText(1471)).toBe('24:31');
    expect(timeText(4325)).toBe('1:12:05');
    expect(distanceText(8000)).toBe('8 km');
    expect(distanceText(5020)).toBe('5.02 km');
    expect(distanceText(400)).toBe('400 m');
    expect(paceText(5000, 1471)).toBe('4:54 a km');
    // Rounding never gives 60 seconds.
    expect(paceText(1000, 299.7)).toBe('5:00 a km');
  });
});
