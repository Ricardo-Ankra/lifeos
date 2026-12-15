import { describe, expect, it } from 'vitest';
import { joinSlots, todayPlanNotes } from './plan';

describe('joinSlots', () => {
  it('joins one, two and three slots', () => {
    expect(joinSlots(['breakfast'])).toBe('breakfast');
    expect(joinSlots(['breakfast', 'lunch'])).toBe('breakfast and lunch');
    expect(joinSlots(['breakfast', 'lunch', 'snack'])).toBe('breakfast, lunch and snacks');
  });
});

describe('todayPlanNotes', () => {
  const items = [
    { slot: 'breakfast' as const, kcal: 400, status: 'planned' as const },
    { slot: 'lunch' as const, kcal: 600, status: 'planned' as const },
    { slot: 'dinner' as const, kcal: 700, status: 'planned' as const },
    { slot: 'snack' as const, kcal: 150, status: 'confirmed' as const },
  ];

  it('counts slots whose time has passed and sums the rest as later', () => {
    // 15:00 in Johannesburg is 13:00 UTC.
    const notes = todayPlanNotes(items, new Date('2026-12-15T13:00:00Z'));
    expect(notes.countedSlots).toEqual(['breakfast', 'lunch']);
    expect(notes.laterKcal).toBe(700);
  });

  it('counts every planned slot once the calendar day is past the log day', () => {
    // 01:30 local on 16 Dec is still the 15 Dec log day.
    const notes = todayPlanNotes(items, new Date('2026-12-15T23:30:00Z'));
    expect(notes.countedSlots).toEqual(['breakfast', 'lunch', 'dinner']);
    expect(notes.laterKcal).toBe(0);
  });
});
