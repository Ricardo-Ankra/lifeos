import { addDays, logDayFor, weekStartOf, type Day } from '@/domain/dates';

/**
 * The day e2e-prepare plans its Shop meal on: this week's Monday, or Tuesday when the log day
 * is Monday, so the Today tab never counts the seeded breakfast. The Shop list counts the
 * whole week, so either day puts it on the same list.
 */
export function shopSeedDay(now: Date): Day {
  const today = logDayFor(now);
  const monday = weekStartOf(today);
  return today === monday ? addDays(monday, 1) : monday;
}
