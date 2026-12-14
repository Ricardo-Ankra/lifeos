import { z } from 'zod';
import { addDays, localDay, type Day } from '@/domain/dates';

/** A number in [min, max] with one plain message for every way it can be wrong. */
export function numberIn(min: number, max: number, message: string, opts: { minExclusive?: boolean } = {}) {
  const base = z.number({ error: message }).finite(message);
  const lower = opts.minExclusive ? base.gt(min, message) : base.min(min, message);
  return lower.max(max, message);
}

export const dayString = z
  .string({ error: 'Enter a valid date.' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.')
  .refine((d) => {
    const parsed = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
  }, 'Enter a valid date.');

/** Throws-free check for the "no more than 7 days ahead" rule. */
export function dayTooFarAhead(day: Day, now: Date): boolean {
  return day > addDays(localDay(now), 7);
}

export const FUTURE_DAY_MESSAGE = 'Choose a day no more than 7 days ahead.';

export const macro = (label: string) =>
  numberIn(0, 1000, `${label} must be from 0 to 1,000 g.`);
