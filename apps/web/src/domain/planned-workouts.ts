import { addDays, weekStartOf, type Day } from './dates';

export const PLANNED_KINDS = ['gym', 'activity', 'other'] as const;
export type PlannedKind = (typeof PLANNED_KINDS)[number];

/** How a workout came to tick off its plan: Mark done, by matching, or a session started from it. */
export const PLAN_LINKS = ['marked', 'matched', 'started'] as const;
export type PlanLink = (typeof PLAN_LINKS)[number];

export type PlannedStatus = 'planned' | 'skipped' | 'done';

/** `hard` is for a gym session, `activity` for an activity. `kcal` left out means estimate it. */
export type NewPlannedWorkout = {
  kind: PlannedKind;
  name: string;
  activity?: string;
  hard?: boolean;
  minutes: number;
  kcal?: number;
  days: Day[];
};

/** Sunday of the eighth week ahead. */
export function lastPlanDay(today: Day): Day {
  return addDays(weekStartOf(today), 8 * 7 + 6);
}
