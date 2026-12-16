/**
 * Activities a workout's energy can be estimated from. MET values are from the 2024 Adult Compendium of
 * Physical Activities (pacompendium.com), taking the general or moderate entry where it lists several
 * efforts. The comment is the Compendium code.
 */
export const ACTIVITIES = [
  { key: 'walk', label: 'Walking', met: 3.8 }, // 17190
  { key: 'brisk-walk', label: 'Brisk walking', met: 4.8 }, // 17200
  { key: 'hike', label: 'Hiking', met: 6.0 }, // 17080
  { key: 'jog', label: 'Jogging', met: 7.5 }, // 12020
  { key: 'run', label: 'Running, about 6 min a km', met: 9.3 }, // 12050
  { key: 'cycle', label: 'Cycling', met: 7.0 }, // 01014
  { key: 'exercise-bike', label: 'Exercise bike', met: 6.8 }, // 01200
  { key: 'weights', label: 'Weights', met: 3.5 }, // 02054
  { key: 'weights-hard', label: 'Weights, hard effort', met: 6.0 }, // 02050
  { key: 'circuit', label: 'Circuit training', met: 5.0 }, // 02035
  { key: 'hiit', label: 'HIIT', met: 7.0 }, // 02210
  { key: 'row', label: 'Rowing machine', met: 5.0 }, // 02071
  { key: 'elliptical', label: 'Elliptical', met: 5.0 }, // 02048
  { key: 'stairs', label: 'Stair machine', met: 9.3 }, // 02065
  { key: 'swim', label: 'Swimming laps', met: 5.8 }, // 18240
  { key: 'aerobics', label: 'Aerobics class', met: 7.3 }, // 02000
  { key: 'yoga', label: 'Yoga', met: 2.3 }, // 02175
  { key: 'pilates', label: 'Pilates', met: 2.8 }, // 02105
  { key: 'soccer', label: 'Soccer', met: 7.0 }, // 15610
  { key: 'touch-rugby', label: 'Touch rugby', met: 6.3 }, // 15562
  { key: 'cricket', label: 'Cricket', met: 4.8 }, // 15150
  { key: 'tennis', label: 'Tennis', met: 6.8 }, // 15675
  { key: 'squash', label: 'Squash', met: 7.3 }, // 15652
  { key: 'golf', label: 'Golf', met: 4.5 }, // 15255
] as const;

export type Activity = (typeof ACTIVITIES)[number];
export type ActivityKey = Activity['key'];

export function activityOf(key: string | null): Activity | null {
  return ACTIVITIES.find((a) => a.key === key) ?? null;
}

/**
 * Gross energy, the way a watch reports it: MET x kg x hours, to the nearest 10 kcal. The forecast takes
 * the baseline burn for those hours off again.
 */
export function estimateWorkoutKcal(w: { activity: ActivityKey; weightKg: number; minutes: number }): number {
  const met = activityOf(w.activity)?.met ?? 0;
  return Math.round((met * w.weightKg * w.minutes) / 60 / 10) * 10;
}
