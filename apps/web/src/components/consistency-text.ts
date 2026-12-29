import type { Consistency, WeekCount } from '@/domain/consistency';

const workouts = (n: number) => (n === 1 ? 'workout' : 'workouts');
const weeks = (n: number) => (n === 1 ? 'week' : 'weeks');

/** This week's count against the weekly number, or the count alone without one. */
export function countText({ count, target }: WeekCount): string {
  if (target === null) return `${count} ${workouts(count)} this week`;
  if (count > target) return `${count} ${workouts(count)} this week, your number is ${target}`;
  return `${count} of ${target} ${workouts(target)} this week`;
}

/** The run so far without the best, or null with no run. */
function soFar({ run, best }: Consistency): string | null {
  if (run === 0) return null;
  if (run === 1) return '1 week so far';
  return run === best ? `${run} weeks in a row, your best yet` : `${run} weeks in a row`;
}

/** Progress: the run and the best. Null without a number, or before any week has reached it. */
export function runText(c: Consistency): string | null {
  if (c.target === null) return null;
  const run = soFar(c);
  if (run === null) return c.best > 0 ? `Best: ${c.best} ${weeks(c.best)}` : null;
  return c.best > c.run ? `${run}. Best: ${c.best}` : run;
}

/** Today: the count and the run on one line. Null with no number and no workout. */
export function todayConsistencyText(c: Consistency): string | null {
  if (c.target === null) return c.count === 0 ? null : countText(c);
  const run = soFar(c);
  return run === null ? countText(c) : `${countText(c)} · ${run}`;
}

/** A week gone by, or null when it had no number. */
export function pastWeekCountText({ count, target }: WeekCount): string | null {
  if (target === null) return null;
  if (count > target) return `${count} ${workouts(count)}, your number was ${target}`;
  return `${count} of ${target} ${workouts(target)}`;
}
