import type { Day } from './dates';

export const GOAL_KINDS = ['fat_loss', 'maintenance', 'muscle_gain'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export const PACE_KINDS = ['percent', 'fixed'] as const;
export type PaceKind = (typeof PACE_KINDS)[number];

/** A goal as it stood from one day on. A later change is a new version; this one stays. */
export type GoalVersion = {
  kind: GoalKind;
  startDay: Day;
  /** Where this effort began; progress is measured from here. */
  originDay: Day | null;
  originWeightKg: number | null;
  targetWeightKg: number | null;
  targetDay: Day | null;
  paceKind: PaceKind;
  /** Percent of body weight a week, or kg a week. */
  paceValue: number;
};
