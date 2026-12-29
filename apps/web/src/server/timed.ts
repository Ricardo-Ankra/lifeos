import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { manualWorkout, timedResult, timedSession } from '@/db/schema';
import { ACTIVITIES } from '@/domain/activities';
import type { Day } from '@/domain/dates';
import {
  DIVISIONS,
  isStation,
  newBests,
  runActivity,
  STATION_INFO,
  TIMED_EVENTS,
  TIMED_KINDS,
  timedName,
  type DatedResult,
  type PlacedResult,
  type TimedInput,
  type TimedKind,
  type TimedResult,
} from '@/domain/timed';
import { distanceText } from '@/domain/timed-text';
import { checkPastDay } from './exercises';
import { isUniqueViolation, NotFoundError, parseInput, ValidationError } from './errors';
import { tickOff, tickOffMatching } from './plan-ticks';
import { checkId, checkRecord, dayString } from './schemas';
import { prepareWorkout } from './workouts';

const TIME = 'Enter a time up to 24 hours.';
const METRES = 'Enter a distance up to 200 km.';
const REPS = 'Reps must be a whole number from 1 to 1,000.';
const WEIGHT = 'Weight must be from 0 to 500 kg.';
const INVALID_ID = 'That workout has an invalid id.';
const UNREADABLE = 'Those results could not be read. Try again.';

const resultSchema = z.object({
  event: z.enum(TIMED_EVENTS, { error: 'Choose a station.' }),
  metres: z.number({ error: METRES }).int(METRES).min(1, METRES).max(200_000, METRES).nullable(),
  reps: z.number({ error: REPS }).int(REPS).min(1, REPS).max(1000, REPS).nullable(),
  weightKg: z.number({ error: WEIGHT }).min(0, WEIGHT).max(500, WEIGHT).nullable(),
  division: z.enum(DIVISIONS, { error: 'Choose a division.' }).nullable(),
  seconds: z.number({ error: TIME }).int(TIME).min(1, TIME).max(86_400, TIME),
});

// Minutes and energy are left to prepareWorkout, which holds the workout's own rules.
const inputSchema = z.object({
  id: z.uuid(INVALID_ID),
  kind: z.enum(TIMED_KINDS, { error: 'Choose what you did.' }),
  day: dayString,
  name: z.string({ error: 'Enter a name.' }).trim().max(200, 'Keep the name to 200 characters.'),
  kcal: z.custom<number>().optional(),
  minutes: z.custom<number>().optional(),
  results: z
    .array(resultSchema.extend({ position: z.number({ error: UNREADABLE }).int(UNREADABLE).min(0, UNREADABLE).max(100, UNREADABLE) }))
    .min(1, 'Add at least one time.')
    .max(60, 'A workout takes up to 60 times.'),
  // A bad plan id never refuses a workout.
  plannedId: z.uuid().optional().catch(undefined),
});

const refuse = (message: string, field = 'results'): never => {
  throw new ValidationError({ [field]: message });
};

/** Keeps just the figures its event is measured by, and refuses one that lacks them. */
function measured<T extends TimedResult>(result: T): T {
  const { event, metres, reps, weightKg, division } = result;
  const none = { metres: null, reps: null, weightKg: null, division: null };
  if (event === 'sim') return division ? { ...result, ...none, division } : refuse('Choose a division.');
  if (event === 'run') return metres !== null ? { ...result, ...none, metres } : refuse(METRES);
  const { label, measure, weights } = STATION_INFO[event];
  if (measure === 'metres' && metres === null) refuse(`Enter a distance for ${label}.`);
  if (measure === 'reps' && reps === null) refuse(`Enter the reps for ${label}.`);
  if (weights && weightKg === null) refuse(`Enter a weight for ${label}.`);
  return {
    ...result,
    ...none,
    metres: measure === 'metres' ? metres : null,
    reps: measure === 'reps' ? reps : null,
    weightKg: weights ? weightKg : null,
  };
}

const total = (results: TimedResult[]) => results.reduce((sum, r) => sum + r.seconds, 0);

/** The workout row and its times, checked against each other. */
async function prepareTimed(db: Db, userId: string, input: z.output<typeof inputSchema>, now: Date) {
  const { kind, day, name, kcal } = input;
  checkPastDay(day, now);
  const results: PlacedResult[] = input.results.map(measured).sort((a, b) => a.position - b.position);
  if (new Set(results.map((r) => r.position)).size !== results.length) refuse(UNREADABLE);
  const [whole, ...parts] = results;

  let minutes = input.minutes ?? Number.NaN;
  if (kind === 'hyrox') {
    if (results.some((r) => r.event === 'sim')) refuse(UNREADABLE);
    // The minutes are whole, so the last one may be part used.
    if (total(results) >= (minutes + 1) * 60) refuse('The times add up to more than that.', 'minutes');
  } else {
    if (whole.position !== 0 || whole.event !== kind || parts.some((r) => r.event === 'sim')) refuse(UNREADABLE);
    minutes = Math.max(1, Math.round(whole.seconds / 60));
  }
  if (kind === 'run') {
    for (const part of parts) {
      if (part.event !== 'run') refuse(UNREADABLE);
      if (part.metres! >= whole.metres! || part.seconds >= whole.seconds) {
        refuse(`Your fastest ${distanceText(part.metres!)} must be shorter than the whole run, in distance and time.`);
      }
    }
  }
  if (kind === 'sim' && total(parts) > whole.seconds) refuse('The splits add up to more than the whole time.');

  // A name that is only an activity's label, as a plan's may be, says less than the distance does.
  const ownName = name !== '' && !ACTIVITIES.some((a) => a.label === name);
  const workoutName = ownName ? name : timedName(kind, whole.metres, distanceText);
  const activity = kind === 'run' ? runActivity(whole.metres!, whole.seconds) : 'hiit';
  const workout = await prepareWorkout(db, userId, { name: workoutName, kcal, minutes, activity, day }, now);
  return { workout: { ...workout, name: workoutName }, results };
}

const isSaved = async (db: Db, userId: string, id: string) =>
  (
    await db
      .select({ id: timedSession.workoutId })
      .from(timedSession)
      .where(and(eq(timedSession.workoutId, id), eq(timedSession.userId, userId)))
  ).length > 0;

const rowsOf = (userId: string, workoutId: string, results: PlacedResult[]) =>
  results.map(({ event, metres, reps, weightKg, division, seconds, position }) => ({
    userId, workoutId, event, metres, reps, weightKg, division, seconds, position,
  }));

/**
 * Saves the workout with its times, and ticks off its plan or one it matches. Sent again, it saves over the first:
 * when an answer is lost the owner may put something right before trying again.
 */
export async function saveTimed(db: Db, userId: string, input: TimedInput, now: Date): Promise<{ id: string }> {
  checkRecord(input);
  const { id } = parseInput(inputSchema.pick({ id: true }), input);
  if (await isSaved(db, userId, id)) return updateTimed(db, userId, input, now);
  const read = parseInput(inputSchema, input);
  try {
    return await db.transaction(async (tx) => {
      const { workout, results } = await prepareTimed(tx, userId, read, now);
      await tx.insert(manualWorkout).values({ ...workout, id, userId });
      await tx.insert(timedSession).values({ workoutId: id, userId, kind: read.kind });
      await tx.insert(timedResult).values(rowsOf(userId, id, results));
      if (!read.plannedId || !(await tickOff(tx, userId, read.plannedId, id, 'started'))) {
        await tickOffMatching(tx, userId, { id, ...workout });
      }
      return { id };
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // The same workout, saved by a request that was in flight at the same time.
    if (await isSaved(db, userId, id)) return updateTimed(db, userId, input, now);
    throw new ValidationError({ id: INVALID_ID });
  }
}

export async function updateTimed(db: Db, userId: string, input: TimedInput, now: Date): Promise<{ id: string }> {
  checkRecord(input);
  const id = checkId(input.id, 'Workout');
  const read = parseInput(inputSchema, input);
  return db.transaction(async (tx) => {
    // Locked, so two edits at once cannot both add their times.
    const [held] = await tx
      .select({ id: timedSession.workoutId })
      .from(timedSession)
      .where(and(eq(timedSession.workoutId, id), eq(timedSession.userId, userId)))
      .for('update');
    if (!held) throw new NotFoundError('Workout');
    const { workout, results } = await prepareTimed(tx, userId, read, now);
    await tx
      .update(manualWorkout)
      .set(workout)
      .where(and(eq(manualWorkout.id, id), eq(manualWorkout.userId, userId)));
    await tx.update(timedSession).set({ kind: read.kind }).where(eq(timedSession.workoutId, id));
    await tx.delete(timedResult).where(eq(timedResult.workoutId, id));
    await tx.insert(timedResult).values(rowsOf(userId, id, results));
    return { id };
  });
}

/** Every time up to a day, those of a workout by the workout's day. */
export async function listTimes(db: Db, userId: string, upTo: Day): Promise<DatedResult[]> {
  const day = sql<Day>`coalesce(${manualWorkout.day}, ${timedResult.day})::text`;
  const rows = await db
    .select({ result: timedResult, day, workoutAt: manualWorkout.createdAt })
    .from(timedResult)
    .leftJoin(manualWorkout, eq(manualWorkout.id, timedResult.workoutId))
    .where(and(eq(timedResult.userId, userId), lte(day, upTo)))
    .orderBy(asc(timedResult.position));
  return rows.map(({ result, day: on, workoutAt }) => ({
    id: result.id,
    workoutId: result.workoutId,
    day: on,
    at: (workoutAt ?? result.createdAt).toISOString(),
    event: result.event,
    metres: result.metres,
    reps: result.reps,
    weightKg: result.weightKg,
    division: result.division,
    seconds: result.seconds,
  }));
}

export type TimedWorkout = {
  id: string;
  kind: TimedKind;
  name: string;
  /** False when it has the name LifeOS gives it, which follows the figures. */
  ownName: boolean;
  day: Day;
  minutes: number;
  kcal: number;
  isEstimate: boolean;
  results: PlacedResult[];
  newBests: string[];
};

export async function getTimed(db: Db, userId: string, id: string): Promise<TimedWorkout> {
  checkId(id, 'Workout');
  const [row] = await db
    .select({ kind: timedSession.kind, workout: manualWorkout })
    .from(timedSession)
    .innerJoin(manualWorkout, eq(manualWorkout.id, timedSession.workoutId))
    .where(and(eq(timedSession.workoutId, id), eq(timedSession.userId, userId)));
  if (!row) throw new NotFoundError('Workout');
  const { kind, workout } = row;
  const [results, times] = await Promise.all([
    db
      .select({
        position: timedResult.position,
        event: timedResult.event,
        metres: timedResult.metres,
        reps: timedResult.reps,
        weightKg: timedResult.weightKg,
        division: timedResult.division,
        seconds: timedResult.seconds,
      })
      .from(timedResult)
      .where(eq(timedResult.workoutId, id))
      .orderBy(asc(timedResult.position)),
    listTimes(db, userId, workout.day),
  ]);
  const at = workout.createdAt.toISOString();
  const before = times.filter((t) => t.workoutId !== id && (t.day < workout.day || t.workoutId === null || t.at < at));
  return {
    id,
    kind,
    name: workout.name,
    ownName: workout.name !== timedName(kind, results[0]?.metres ?? null, distanceText),
    day: workout.day,
    minutes: workout.minutes,
    kcal: workout.kcal,
    isEstimate: workout.isEstimate,
    results,
    newBests: newBests(before, results),
  };
}

const earlierSchema = resultSchema.extend({ day: dayString });

/** A time from before LifeOS. It is not a workout, so it burns nothing and counts for no week. */
export async function addEarlierTime(db: Db, userId: string, input: TimedResult & { day: Day }, now: Date): Promise<void> {
  checkRecord(input);
  const { day, ...result } = parseInput(earlierSchema, input);
  checkPastDay(day, now);
  await db.insert(timedResult).values({ userId, day, position: 0, ...measured(result) });
}

export async function deleteEarlierTime(db: Db, userId: string, id: string): Promise<void> {
  checkId(id, 'Earlier time');
  const rows = await db
    .delete(timedResult)
    .where(and(eq(timedResult.id, id), eq(timedResult.userId, userId), isNull(timedResult.workoutId)))
    .returning({ id: timedResult.id });
  if (rows.length === 0) throw new NotFoundError('Earlier time');
}

/** Each station as it was last done, for a new row to start from. */
export function lastStations(times: DatedResult[]) {
  const last: Partial<Record<string, Pick<DatedResult, 'metres' | 'reps' | 'weightKg'>>> = {};
  for (const { event, metres, reps, weightKg } of [...times].sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at))) {
    if (isStation(event)) last[event] = { metres, reps, weightKg };
  }
  return last;
}
