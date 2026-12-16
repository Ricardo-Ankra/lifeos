import { describe, expect, it } from 'vitest';
import { ACTIVITIES, activityOf, estimateWorkoutKcal } from './activities';

describe('activities', () => {
  it('estimates MET x kg x hours, to the nearest 10 kcal', () => {
    // Jogging is 7.5 MET: 7.5 x 80 x 0.75 = 450.
    expect(estimateWorkoutKcal({ activity: 'jog', weightKg: 80, minutes: 45 })).toBe(450);
    // Walking is 3.8 MET: 3.8 x 71 x 0.5 = 134.9.
    expect(estimateWorkoutKcal({ activity: 'walk', weightKg: 71, minutes: 30 })).toBe(130);
  });

  it('finds an activity by key and nothing for anything else', () => {
    expect(activityOf('weights')?.label).toBe('Weights');
    expect(activityOf('toString')).toBeNull();
    expect(activityOf('')).toBeNull();
    expect(activityOf(null)).toBeNull();
  });

  it('has unique keys and labels, and plausible METs', () => {
    expect(new Set(ACTIVITIES.map((a) => a.key)).size).toBe(ACTIVITIES.length);
    expect(new Set(ACTIVITIES.map((a) => a.label)).size).toBe(ACTIVITIES.length);
    for (const a of ACTIVITIES) {
      expect(a.met).toBeGreaterThan(1);
      expect(a.met).toBeLessThan(12);
    }
  });
});
