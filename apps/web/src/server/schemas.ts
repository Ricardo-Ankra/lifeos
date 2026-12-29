import { z } from 'zod';
import { addDays, logDayFor, weekStartOf, type Day } from '@/domain/dates';
import { NotFoundError, ValidationError } from './errors';

/** A number in [min, max] with one plain message for every way it can be wrong. */
export function numberIn(min: number, max: number, message: string, opts: { minExclusive?: boolean } = {}) {
  const base = z.number({ error: message }).finite(message);
  const lower = opts.minExclusive ? base.gt(min, message) : base.min(min, message);
  return lower.max(max, message);
}

export const UNREADABLE_MESSAGE = 'That could not be read. Try again.';

/** A server action receives whatever a caller sends, so an input's shape is checked before it is read. */
export function checkRecord(input: unknown): void {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: UNREADABLE_MESSAGE });
  }
}

export const dayString = z
  .string({ error: 'Enter a valid date.' })
  .regex(/^(?!0000)\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.')
  .refine((d) => {
    const parsed = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
  }, 'Enter a valid date.');

/** Throws-free check for the "no more than 7 days ahead" rule. */
export function dayTooFarAhead(day: Day, now: Date): boolean {
  return day > addDays(logDayFor(now), 7);
}

export const FUTURE_DAY_MESSAGE = 'Choose a day no more than 7 days ahead.';

export const macro = (label: string) =>
  numberIn(0, 1000, `${label} must be from 0 to 1,000 g.`);

/** A malformed id cannot match any row, so it is a NotFoundError, not a database error. */
export function checkId(id: string, what: string): string {
  if (!z.uuid().safeParse(id).success) throw new NotFoundError(what);
  return id;
}

/** Validates a 'YYYY-MM-DD' argument, reporting it under `field`. */
export function checkDay(day: unknown, field = 'day'): Day {
  const r = dayString.safeParse(day);
  if (!r.success) throw new ValidationError({ [field]: r.error.issues[0].message });
  return r.data;
}

export function checkWeekStart(weekStart: unknown): Day {
  const day = checkDay(weekStart, 'weekStart');
  if (weekStartOf(day) !== day) {
    throw new ValidationError({ weekStart: 'A week starts on a Monday.' });
  }
  return day;
}
