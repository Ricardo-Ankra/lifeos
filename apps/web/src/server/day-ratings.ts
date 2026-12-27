import { and, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { dayRating } from '@/db/schema';
import { logDayFor, type Day } from '@/domain/dates';
import { DAY_RATINGS, type DayRating } from '@/domain/day-rating';
import { ValidationError } from './errors';
import { checkDay } from './schemas';

/** Rates a day gone by, in place of any rating it had. Today has live figures, so it waits until it is over. */
export async function setDayRating(
  db: Db,
  userId: string,
  input: { day: Day; rating: DayRating },
  now: Date,
): Promise<void> {
  const day = checkDay(input.day);
  const rating = z.enum(DAY_RATINGS).safeParse(input.rating);
  if (!rating.success) throw new ValidationError({ rating: 'Choose one of the ratings.' });
  if (day >= logDayFor(now)) throw new ValidationError({ day: 'Only a day gone by can be rated.' });

  const set = { rating: rating.data, updatedAt: now };
  await db
    .insert(dayRating)
    .values({ userId, day, ...set })
    .onConflictDoUpdate({ target: [dayRating.userId, dayRating.day], set });
}

/** The owner's ratings from one day to another, both included. Days with none are left out. */
export async function listDayRatings(db: Db, userId: string, from: Day, to: Day): Promise<Map<Day, DayRating>> {
  const rows = await db
    .select({ day: dayRating.day, rating: dayRating.rating })
    .from(dayRating)
    .where(and(eq(dayRating.userId, userId), gte(dayRating.day, from), lte(dayRating.day, to)));
  return new Map(rows.map((r) => [r.day, r.rating]));
}
