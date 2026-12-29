import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { manualWorkout, plannedWorkout } from '@/db/schema';
import type { Day } from '@/domain/dates';
import { matchPlanned, type PlanLink } from '@/domain/planned-workouts';
import { isUniqueViolation } from './errors';

// Linking a workout to the plan it completes. This file must not import workouts.ts, which imports it.
//
// Every write that reads or changes a plan's link locks the plan's row first, then reads the link in a second
// statement. That statement sees whatever the last holder of the lock saved, so no two of them can cross.
// Several plans are always locked in `listedOrder`, so two writes do not take them in opposite orders.
//
// The exception is deleteWorkout and deleteGymSession, which take a link away without locking its plan. The key
// share read in `linksTo` covers them.

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** The order the plans of a day are listed in. The id settles a tie, so there is only ever one order. */
export const listedOrder = [asc(plannedWorkout.position), asc(plannedWorkout.createdAt), asc(plannedWorkout.id)];

/**
 * The workouts linked to these plans, whose rows are already locked. A workout being deleted at this moment is
 * waited for, so it never counts as the one that did the plan.
 */
function linksTo(tx: Db, userId: string, planIds: string[]) {
  return tx
    .select({ planId: manualWorkout.plannedWorkoutId, workoutId: manualWorkout.id, link: manualWorkout.planLink })
    .from(manualWorkout)
    .where(and(eq(manualWorkout.userId, userId), inArray(manualWorkout.plannedWorkoutId, planIds)))
    .for('key share');
}

/** Locks one of the owner's plans, then reads the workout that did it. Null when there is no such plan. */
export async function lockPlan(tx: Db, userId: string, id: string) {
  // A malformed id cannot match any row.
  if (!z.uuid().safeParse(id).success) return null;
  const [plan] = await tx
    .select()
    .from(plannedWorkout)
    .where(and(eq(plannedWorkout.id, id), eq(plannedWorkout.userId, userId)))
    .for('update');
  if (!plan) return null;
  const [done] = await linksTo(tx, userId, [id]);
  return { plan, done: done ?? null };
}

async function linkTo(tx: Db, userId: string, plannedId: string, workoutId: string, link: PlanLink): Promise<void> {
  await tx
    .update(manualWorkout)
    .set({ plannedWorkoutId: plannedId, planLink: link })
    .where(and(eq(manualWorkout.id, workoutId), eq(manualWorkout.userId, userId)));
}

class NotTicked extends Error {}

/**
 * Tries one tick-off in a savepoint of the caller's transaction. When it comes to nothing, going back to the
 * savepoint lets go of the plans, so a caller that tries another way never holds one while waiting for the next.
 * It also keeps the caller's workout when the database refuses the link.
 */
async function attempt(tx: Db, run: (savepoint: Tx) => Promise<boolean>): Promise<boolean> {
  try {
    await tx.transaction(async (savepoint) => {
      if (!(await run(savepoint))) throw new NotTicked();
    });
    return true;
  } catch (err) {
    if (err instanceof NotTicked || isUniqueViolation(err)) return false;
    throw err;
  }
}

/** Links a workout to a plan the caller has locked and found not done, clearing a skip. */
export async function tickOffHeld(
  tx: Db,
  userId: string,
  plan: { id: string; skipped: boolean },
  workoutId: string,
  link: 'marked' | 'started',
): Promise<void> {
  if (plan.skipped) {
    await tx
      .update(plannedWorkout)
      .set({ skipped: false, updatedAt: new Date() })
      .where(and(eq(plannedWorkout.id, plan.id), eq(plannedWorkout.userId, userId)));
  }
  await linkTo(tx, userId, plan.id, workoutId, link);
}

/** Locks the plan and links the workout to it, clearing a skip. False when it is gone, already done or not the owner's. */
export async function tickOff(
  tx: Db,
  userId: string,
  plannedId: string,
  workoutId: string,
  link: 'marked' | 'started',
): Promise<boolean> {
  return attempt(tx, async (savepoint) => {
    const held = await lockPlan(savepoint, userId, plannedId);
    if (!held || held.done) return false;
    await tickOffHeld(savepoint, userId, held.plan, workoutId, link);
    return true;
  });
}

/** Links a newly logged workout to a plan of its day that it matches, if one is open. */
export async function tickOffMatching(
  tx: Db,
  userId: string,
  workout: { id: string; day: Day; name: string; activity: string | null },
): Promise<void> {
  await attempt(tx, async (savepoint) => {
    const plans = await savepoint
      .select()
      .from(plannedWorkout)
      .where(
        and(eq(plannedWorkout.userId, userId), eq(plannedWorkout.day, workout.day), eq(plannedWorkout.skipped, false)),
      )
      .orderBy(...listedOrder)
      .for('update');
    if (plans.length === 0) return false;
    const links = await linksTo(
      savepoint,
      userId,
      plans.map((p) => p.id),
    );
    const done = new Set(links.map((l) => l.planId));
    const match = matchPlanned(
      workout,
      plans.filter((p) => !done.has(p.id)),
    );
    if (!match) return false;
    await linkTo(savepoint, userId, match.id, workout.id, 'matched');
    return true;
  });
}
