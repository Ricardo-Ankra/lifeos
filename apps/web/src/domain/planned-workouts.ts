import { addDays, weekStartOf, type Day } from './dates';
import { normaliseName } from './nutrition';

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

/** What Mark done sends. The phone makes `workoutId`, so sending it twice saves it once. */
export type DoneWorkout = {
  workoutId: string;
  plannedId: string;
  day: Day;
  name: string;
  activity: string | null;
  minutes: number;
  kcal?: number;
};

export type WorkoutToCome = { day: Day; minutes: number; kcal: number };

/** Planned, today or later, neither done nor skipped, and with a burn known. */
export function workoutsToCome(
  days: { planned: { day: Day; status: PlannedStatus; minutes: number; kcal: number | null }[] }[],
  today: Day,
): WorkoutToCome[] {
  return days.flatMap((d) =>
    d.planned.flatMap(({ day, status, minutes, kcal }) =>
      status === 'planned' && day >= today && kcal !== null ? [{ day, minutes, kcal }] : [],
    ),
  );
}

/** The two weights activities count as the same when matching (section 5.4), and so do the two running ones. */
const withoutEffort = (activity: string) =>
  activity === 'weights-hard' ? 'weights' : activity === 'jog' ? 'run' : activity;

/** The plan a newly logged workout ticks off, from those still open in the order they are listed: by name, else by activity. */
export function matchPlanned<T extends { kind: PlannedKind; name: string; activity: string | null }>(
  workout: { name: string; activity: string | null },
  open: T[],
): T | undefined {
  const name = normaliseName(workout.name);
  const byName = open.find((p) => normaliseName(p.name) === name);
  if (byName || workout.activity === null) return byName;
  const activity = withoutEffort(workout.activity);
  const byActivity = open.filter(
    (p) => p.kind === 'activity' && p.activity !== null && withoutEffort(p.activity) === activity,
  );
  // With a run and a jog both planned, the one that was done goes before the one that is only like it.
  return byActivity.find((p) => p.activity === workout.activity) ?? byActivity[0];
}

/** Sunday of the eighth week ahead. */
export function lastPlanDay(today: Day): Day {
  return addDays(weekStartOf(today), 8 * 7 + 6);
}
