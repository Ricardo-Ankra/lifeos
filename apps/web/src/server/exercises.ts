import { and, eq, type SQL } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { exercise } from '@/db/schema';
import type { GymExercise } from '@/domain/gym-book';
import { normaliseName } from '@/domain/nutrition';

const columns = { id: exercise.id, name: exercise.name, kind: exercise.kind };

/**
 * The owner's exercise for one the phone sent: by id, then by name, else a new one. A stored name and
 * kind win. Safe inside a transaction: a clash is skipped, never raised, because an error there would
 * abort the whole transaction in Postgres.
 */
export async function ensureExercise(db: Db, userId: string, e: GymExercise): Promise<GymExercise> {
  const find = async (match: SQL) => {
    const [row] = await db.select(columns).from(exercise).where(and(eq(exercise.userId, userId), match));
    return row;
  };
  const normName = normaliseName(e.name);
  const byName = eq(exercise.normName, normName);
  const held = (await find(eq(exercise.id, e.id))) ?? (await find(byName));
  if (held) return held;

  const insert = async (values: { id?: string }) => {
    const [row] = await db
      .insert(exercise)
      .values({ ...values, userId, name: e.name.trim(), normName, kind: e.kind })
      .onConflictDoNothing()
      .returning(columns);
    return row;
  };
  // Nothing back means the name was saved meanwhile, or the id is someone else's: then take a new id.
  return (await insert({ id: e.id })) ?? (await find(byName)) ?? (await insert({})) ?? (await find(byName));
}
