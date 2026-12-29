import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { gymSession, manualWorkout, plannedWorkout, timedSession } from '@/db/schema';
import { activityOf, estimateWorkoutKcal } from '@/domain/activities';
import { addDays, logDayFor, weekDays, weekStartOf, type Day } from '@/domain/dates';
import { normaliseName } from '@/domain/nutrition';
import {
  PLANNED_KINDS,
  type NewPlannedWorkout,
  type PlanLink,
  type PlannedKind,
  type PlannedStatus,
} from '@/domain/planned-workouts';
import { ENTER_KCAL_MESSAGE, ENTER_NAME_MESSAGE, PLAN_DAYS_MESSAGE } from '@/domain/workout-limits';
import { NotFoundError, ValidationError } from './errors';
import { checkPlanWeek } from './plan';
import { listedOrder, lockPlan, type Tx } from './plan-ticks';
import { checkDay, checkRecord, checkWeekStart } from './schemas';
import { prepareWorkout, weightsByDay } from './workouts';

/** The real workout that ticked a plan off. */
export type DoneView = {
  workoutId: string;
  link: PlanLink;
  name: string;
  day: Day;
  minutes: number;
  kcal: number;
  isEstimate: boolean;
  activity: string | null;
  gymSessionId: string | null;
  /** A run, Hyrox session or sim, which has a screen of its own as a gym session does. */
  timed: boolean;
};

/** `kcal` is the typed burn or the estimate for the weight on that day; null when no weight is known. */
export type PlannedWorkoutView = {
  id: string;
  day: Day;
  kind: PlannedKind;
  name: string;
  activity: string | null;
  minutes: number;
  kcal: number | null;
  isEstimate: boolean;
  weightKg: number | null;
  status: PlannedStatus;
  done: DoneView | null;
};

export type DayWorkouts = {
  day: Day;
  planned: PlannedWorkoutView[];
  /** The day's workouts that no plan is linked to. */
  alsoDone: { id: string; name: string; minutes: number }[];
  hasWorkout: boolean;
};

/** `kcal` is the typed burn only. */
export type PastSession = { name: string; minutes: number; hard: boolean; kcal: number | null };

const DONE_MESSAGE = 'This workout is already done.';
const PAST_DAY_MESSAGE = 'Choose today or a later day.';
const WEEK_TAKEN_MESSAGE = 'This week already has workouts planned.';

type PlanRow = typeof plannedWorkout.$inferSelect;

/** Today or later, inside the planning window. Refusals are reported under `field`. */
function checkPlannedDay(value: unknown, field: string, now: Date): Day {
  const day = checkDay(value, field);
  if (day < logDayFor(now)) throw new ValidationError({ [field]: PAST_DAY_MESSAGE });
  try {
    checkPlanWeek(weekStartOf(day), now);
  } catch (err) {
    if (err instanceof ValidationError) throw new ValidationError({ [field]: err.fields.weekStart });
    throw err;
  }
  return day;
}

/** The place after the last plan of a day. */
async function endOfDay(tx: Tx, userId: string, day: Day): Promise<number> {
  const [{ top }] = await tx
    .select({ top: sql<number>`coalesce(max(${plannedWorkout.position}), -1)::int` })
    .from(plannedWorkout)
    .where(and(eq(plannedWorkout.userId, userId), eq(plannedWorkout.day, day)));
  return top + 1;
}

export async function loadWeekWorkouts(db: Db, userId: string, weekStart: Day): Promise<DayWorkouts[]> {
  const days = weekDays(checkWeekStart(weekStart));
  const [plans, workouts, weightOn] = await Promise.all([
    weekPlans(db, userId, days[0]),
    db
      .select()
      .from(manualWorkout)
      .where(and(eq(manualWorkout.userId, userId), gte(manualWorkout.day, days[0]), lte(manualWorkout.day, days[6])))
      .orderBy(asc(manualWorkout.createdAt)),
    weightsByDay(db, userId),
  ]);
  const done = await doneByPlan(
    db,
    userId,
    plans.map((p) => p.id),
  );

  const views = plans.map((p): PlannedWorkoutView => {
    const weightKg = weightOn(p.day);
    const activity = activityOf(p.activity);
    const estimate =
      activity && weightKg !== null
        ? estimateWorkoutKcal({ activity: activity.key, weightKg, minutes: p.minutes })
        : null;
    const real = done.get(p.id) ?? null;
    return {
      id: p.id,
      day: p.day,
      kind: p.kind,
      name: p.name,
      activity: p.activity,
      minutes: p.minutes,
      kcal: p.kcal ?? estimate,
      isEstimate: p.kcal === null,
      weightKg,
      status: real ? 'done' : p.skipped ? 'skipped' : 'planned',
      done: real,
    };
  });

  return days.map((day) => {
    const planned = views.filter((v) => v.day === day);
    const logged = workouts.filter((w) => w.day === day);
    return {
      day,
      planned,
      alsoDone: logged.filter((w) => !w.plannedWorkoutId).map(({ id, name, minutes }) => ({ id, name, minutes })),
      hasWorkout: logged.length > 0 || planned.some((p) => p.status !== 'skipped'),
    };
  });
}

/** The linked workout of each plan that has one, whatever day it was moved to. */
async function doneByPlan(db: Db, userId: string, planIds: string[]): Promise<Map<string, DoneView>> {
  const out = new Map<string, DoneView>();
  if (planIds.length === 0) return out;
  const rows = await db
    .select({
      workout: manualWorkout,
      gymSessionId: gymSession.id,
      timed: sql<boolean>`${timedSession.workoutId} is not null`,
    })
    .from(manualWorkout)
    .leftJoin(gymSession, eq(gymSession.workoutId, manualWorkout.id))
    .leftJoin(timedSession, eq(timedSession.workoutId, manualWorkout.id))
    .where(and(eq(manualWorkout.userId, userId), inArray(manualWorkout.plannedWorkoutId, planIds)));
  for (const { workout: w, gymSessionId, timed } of rows) {
    out.set(w.plannedWorkoutId!, {
      workoutId: w.id,
      link: w.planLink!,
      name: w.name,
      day: w.day,
      minutes: w.minutes,
      kcal: w.kcal,
      isEstimate: w.isEstimate,
      activity: w.activity,
      gymSessionId,
      timed,
    });
  }
  return out;
}

/** The latest gym session of each name, latest first, to plan the next one from. */
export async function listPastSessions(db: Db, userId: string, today: Day): Promise<PastSession[]> {
  const rows = await db
    .select({
      name: manualWorkout.name,
      minutes: manualWorkout.minutes,
      activity: manualWorkout.activity,
      kcal: manualWorkout.kcal,
      isEstimate: manualWorkout.isEstimate,
    })
    .from(gymSession)
    .innerJoin(manualWorkout, eq(manualWorkout.id, gymSession.workoutId))
    .where(and(eq(gymSession.userId, userId), lte(manualWorkout.day, checkDay(today, 'today'))))
    .orderBy(desc(manualWorkout.day), desc(gymSession.startedAt));
  const latest = new Map<string, PastSession>();
  for (const r of rows) {
    const key = normaliseName(r.name);
    if (latest.has(key)) continue;
    latest.set(key, {
      name: r.name,
      minutes: r.minutes,
      hard: r.activity === 'weights-hard',
      kcal: r.isEstimate ? null : r.kcal,
    });
  }
  return [...latest.values()];
}

/** The figures a plan is saved with, checked by the workout's own rules. Its days are checked apart. */
async function preparePlan(db: Db, userId: string, input: Omit<NewPlannedWorkout, 'days'>, now: Date) {
  const { kind, minutes, kcal } = input;
  if (!PLANNED_KINDS.includes(kind)) throw new ValidationError({ form: 'Choose a kind of workout.' });
  let activity: string | undefined;
  if (kind === 'gym') {
    if (typeof input.name !== 'string' || !input.name.trim()) throw new ValidationError({ name: ENTER_NAME_MESSAGE });
    if (input.hard !== undefined && typeof input.hard !== 'boolean') {
      throw new ValidationError({ form: 'Say whether it is a hard effort.' });
    }
    activity = input.hard ? 'weights-hard' : 'weights';
  } else if (kind === 'activity') {
    if (!input.activity) throw new ValidationError({ form: 'Choose an activity from the list.' });
    activity = input.activity;
  }
  const workout = await prepareWorkout(db, userId, { name: input.name, minutes, kcal, activity }, now);
  return {
    kind,
    // A workout named after an activity follows the activity. A gym session keeps the name it was given.
    name: kind === 'gym' ? input.name.trim() : workout.name,
    minutes: workout.minutes,
    activity: workout.activity,
    // An estimate is not stored: it is worked out again for the weight on the day.
    kcal: kcal === undefined ? null : workout.kcal,
  };
}

export async function addPlannedWorkouts(
  db: Db,
  userId: string,
  input: NewPlannedWorkout,
  now: Date,
): Promise<string[]> {
  checkRecord(input);
  const figures = await preparePlan(db, userId, input, now);
  if (!Array.isArray(input.days) || input.days.length === 0 || input.days.length > 7) {
    throw new ValidationError({ days: PLAN_DAYS_MESSAGE });
  }
  const days = [...new Set(input.days.map((d) => checkPlannedDay(d, 'days', now)))];
  return db.transaction(async (tx) => {
    const created: string[] = [];
    for (const day of days) {
      const [row] = await tx
        .insert(plannedWorkout)
        .values({ userId, day, ...figures, position: await endOfDay(tx, userId, day) })
        .returning({ id: plannedWorkout.id });
      created.push(row.id);
    }
    return created;
  });
}

/** Runs a write to one plan that is not done. The plan stays locked, so the write cannot cross with a tick-off. */
async function writeOpenPlan(
  db: Db,
  userId: string,
  id: string,
  write: (tx: Tx, plan: PlanRow) => Promise<void>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const held = await lockPlan(tx, userId, id);
    if (!held) throw new NotFoundError('Planned workout');
    if (held.done) throw new ValidationError({ form: DONE_MESSAGE });
    await write(tx, held.plan);
  });
}

export async function changePlannedWorkout(
  db: Db,
  userId: string,
  id: string,
  input: { day: Day; minutes: number; kcal?: number },
  now: Date,
): Promise<void> {
  checkRecord(input);
  await writeOpenPlan(db, userId, id, async (tx, plan) => {
    // A missed plan may keep its own day gone by.
    const day = input.day === plan.day ? plan.day : checkPlannedDay(input.day, 'day', now);
    if (plan.kind === 'other' && input.kcal === undefined) throw new ValidationError({ kcal: ENTER_KCAL_MESSAGE });
    const figures = await preparePlan(
      tx,
      userId,
      {
        kind: plan.kind,
        name: plan.name,
        activity: plan.activity ?? undefined,
        hard: plan.activity === 'weights-hard',
        minutes: input.minutes,
        kcal: input.kcal,
      },
      now,
    );
    await tx
      .update(plannedWorkout)
      .set({
        day,
        minutes: figures.minutes,
        kcal: figures.kcal,
        position: day === plan.day ? plan.position : await endOfDay(tx, userId, day),
        updatedAt: new Date(),
      })
      .where(and(eq(plannedWorkout.id, plan.id), eq(plannedWorkout.userId, userId)));
  });
}

async function setSkipped(db: Db, userId: string, id: string, skipped: boolean): Promise<void> {
  await writeOpenPlan(db, userId, id, async (tx) => {
    await tx
      .update(plannedWorkout)
      .set({ skipped, updatedAt: new Date() })
      .where(and(eq(plannedWorkout.id, id), eq(plannedWorkout.userId, userId)));
  });
}

export async function skipPlannedWorkout(db: Db, userId: string, id: string): Promise<void> {
  await setSkipped(db, userId, id, true);
}

export async function unskipPlannedWorkout(db: Db, userId: string, id: string): Promise<void> {
  await setSkipped(db, userId, id, false);
}

export async function removePlannedWorkout(db: Db, userId: string, id: string): Promise<void> {
  await writeOpenPlan(db, userId, id, async (tx) => {
    await tx.delete(plannedWorkout).where(and(eq(plannedWorkout.id, id), eq(plannedWorkout.userId, userId)));
  });
}

/** The plans of the seven days from a Monday, in the order each day shows them. */
function weekPlans(db: Db | Tx, userId: string, weekStart: Day) {
  return db
    .select()
    .from(plannedWorkout)
    .where(
      and(
        eq(plannedWorkout.userId, userId),
        gte(plannedWorkout.day, weekStart),
        lte(plannedWorkout.day, addDays(weekStart, 6)),
      ),
    )
    .orderBy(...listedOrder);
}

/** Last week's plans that would land today or later in this one. */
const stillToCome = (lastWeek: PlanRow[], now: Date) => lastWeek.filter((p) => addDays(p.day, 7) >= logDayFor(now));

/** Whether copying into this week would add anything (section 4.4). */
export async function canCopyWorkouts(db: Db, userId: string, weekStart: Day, now: Date): Promise<boolean> {
  checkPlanWeek(weekStart, now);
  if ((await weekPlans(db, userId, weekStart)).length > 0) return false;
  return stillToCome(await weekPlans(db, userId, addDays(weekStart, -7)), now).length > 0;
}

/** Returns how many were copied. */
export async function copyLastWeekWorkouts(db: Db, userId: string, weekStart: Day, now: Date): Promise<number> {
  checkPlanWeek(weekStart, now);
  return db.transaction(async (tx) => {
    // Last week's rows are locked first, so a second copy waits here and then sees what the first one added.
    const lastWeek = await weekPlans(tx, userId, addDays(weekStart, -7)).for('update');
    if ((await weekPlans(tx, userId, weekStart)).length > 0) {
      throw new ValidationError({ form: WEEK_TAKEN_MESSAGE });
    }
    const source = stillToCome(lastWeek, now);
    if (source.length === 0) return 0;
    const past = await listPastSessions(tx, userId, logDayFor(now));
    const latest = new Map(past.map((s) => [normaliseName(s.name), s]));
    // Numbered afresh, because two plans saved at once can share a place.
    const placed = new Map<Day, number>();
    const nextPlace = (day: Day) => {
      const place = placed.get(day) ?? 0;
      placed.set(day, place + 1);
      return place;
    };
    await tx.insert(plannedWorkout).values(
      source.map((p) => {
        const session = p.kind === 'gym' ? latest.get(normaliseName(p.name)) : undefined;
        return {
          userId,
          day: addDays(p.day, 7),
          kind: p.kind,
          name: p.name,
          position: nextPlace(p.day),
          ...(session
            ? { minutes: session.minutes, activity: session.hard ? 'weights-hard' : 'weights', kcal: session.kcal }
            : { minutes: p.minutes, activity: p.activity, kcal: p.kcal }),
        };
      }),
    );
    return source.length;
  });
}
