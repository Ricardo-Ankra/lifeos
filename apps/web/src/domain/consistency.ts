import { addDays, weekStartOf, type Day } from './dates';

/** The weekly number from `weekStart` on; null when it was removed. */
export type NumberChange = { weekStart: Day; perWeek: number | null };

/** `days`: the day of every logged workout, one entry a workout, in any order. */
export type TrainingRecord = { changes: NumberChange[]; days: Day[] };

export type WeekCount = { count: number; target: number | null };

/** `run` is the weeks in a row that reached their number, and `best` the longest such run. */
export type Consistency = WeekCount & { run: number; best: number };

/** The number in force in a week: the last one set in it or before it. */
function targetOf(changes: NumberChange[], weekStart: Day): number | null {
  let latest: NumberChange | null = null;
  for (const c of changes) {
    if (c.weekStart <= weekStart && (latest === null || c.weekStart > latest.weekStart)) latest = c;
  }
  return latest?.perWeek ?? null;
}

/** A week's workouts, Monday to Sunday. A day still to come is not counted until it arrives. */
export function weekCount({ changes, days }: TrainingRecord, weekStart: Day, today: Day): WeekCount {
  const end = addDays(weekStart, 6);
  const last = end < today ? end : today;
  return {
    count: days.filter((d) => d >= weekStart && d <= last).length,
    target: targetOf(changes, weekStart),
  };
}

/**
 * This week's count, and the runs of weeks that reached their number, from the week a number was
 * first set. Weeks without one are passed over. This week cannot end a run until it is over.
 */
export function consistencyOf(record: TrainingRecord, today: Day): Consistency {
  const thisWeek = weekStartOf(today);
  const first = record.changes
    .filter((c) => c.perWeek !== null)
    .map((c) => c.weekStart)
    .sort()[0];
  let run = 0;
  let best = 0;
  for (let week = first ?? thisWeek; week <= thisWeek; week = addDays(week, 7)) {
    const { count, target } = weekCount(record, week, today);
    if (target === null) continue;
    if (count >= target) best = Math.max(best, ++run);
    else if (week < thisWeek) run = 0;
  }
  return { ...weekCount(record, thisWeek, today), run, best };
}
