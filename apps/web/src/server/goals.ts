import { and, asc, desc, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { goal, weighIn } from '@/db/schema';
import { logDayFor, weekStartOf, type Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import { GOAL_KINDS, type GoalKind, type GoalVersion } from '@/domain/goal';
import { planFatLoss, planMaintenance, planMuscleGain, type GoalContext } from '@/domain/goal-plan';
import { loadBody, type Missing } from './body';
import { ValidationError, zodFields } from './errors';
import { getProfile } from './profile';
import { dayString } from './schemas';

export { ValidationError } from './errors';

/** Every version of the owner's goal, earliest first. */
export async function listGoals(db: Db, userId: string): Promise<GoalVersion[]> {
  return db
    .select({
      kind: goal.kind,
      startDay: goal.startDay,
      originDay: goal.originDay,
      originWeightKg: goal.originWeightKg,
      targetWeightKg: goal.targetWeightKg,
      targetDay: goal.targetDay,
      paceKind: goal.paceKind,
      paceValue: goal.paceValue,
      burnAdjustKcal: goal.burnAdjustKcal,
      hiddenUntil: goal.hiddenUntil,
    })
    .from(goal)
    .where(eq(goal.userId, userId))
    .orderBy(asc(goal.startDay));
}

export type GoalScreen = {
  status: 'ok';
  context: GoalContext;
  /** The goal as it stands, or null before the first. */
  current: GoalVersion | null;
  /** Null when the weight is the starting weight from Settings. */
  weighedOn: Day | null;
  energyUnit: EnergyUnit;
};

export async function loadGoalScreen(
  db: Db,
  userId: string,
  now: Date,
): Promise<GoalScreen | { status: 'incomplete'; missing: Missing[] }> {
  const today = logDayFor(now);
  const body = await loadBody(db, userId, weekStartOf(today));
  if (body.status === 'incomplete') return body;
  const { profile } = body;
  const current = (await listGoals(db, userId)).at(-1) ?? null;
  return {
    status: 'ok',
    context: {
      today,
      weightKg: body.weightKg,
      heightCm: body.heightCm,
      baselineKcal: body.baselineKcal + (current?.burnAdjustKcal ?? 0),
      minimumKcal: body.floorKcal,
      typed: { proteinG: profile.proteinG, fatG: profile.fatG, carbsG: profile.carbsG, fibreG: profile.fibreG },
    },
    current,
    weighedOn: body.weighedOn,
    energyUnit: profile.energyUnit,
  };
}

/** `choice` and `targetDay` count for nothing on maintenance, which has one plan and no date. */
export type GoalChoice = { kind: GoalKind; choice: 'recommended' | 'own'; targetWeightKg: number; targetDay: Day | null };

const choiceSchema = z.object({
  kind: z.enum(GOAL_KINDS, { error: 'Choose what you want to do.' }),
  choice: z.enum(['recommended', 'own'], { error: 'Choose the recommended plan or your own date.' }),
  targetWeightKg: z.number({ error: 'Enter a target weight in kg.' }),
  targetDay: dayString.nullable(),
});

/**
 * Saves a plan the Goal screen shows as a new version, worked out again from
 * today's figures: the screen may have been open since yesterday.
 */
export async function saveGoal(db: Db, userId: string, input: GoalChoice, now: Date): Promise<void> {
  const parsed = choiceSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError(zodFields(parsed.error));
  const { kind, targetWeightKg } = parsed.data;

  const screen = await loadGoalScreen(db, userId, now);
  if (screen.status === 'incomplete') {
    throw new ValidationError({ form: 'Finish your profile in Settings before setting a goal.' });
  }
  const { context, current } = screen;
  const pace = chosenPace(context, parsed.data);

  // The same effort carries on through a change of target or pace, so progress keeps its start.
  const effort = effortCarriedOn(await listGoals(db, userId), kind, context.today);
  // Read again, so a first weight that was mistyped and since corrected does not stay as the start.
  const originWeightKg = effort
    ? ((await weightUpTo(db, userId, effort.originDay)) ??
      (await getProfile(db, userId)).startWeightKg ??
      effort.originWeightKg)
    : context.weightKg;
  const values = {
    kind,
    originDay: effort?.originDay ?? context.today,
    originWeightKg,
    targetWeightKg,
    ...pace,
    // About the person and not the goal, so it goes along to any kind.
    burnAdjustKcal: current?.burnAdjustKcal ?? 0,
    hiddenUntil: current?.kind === kind ? current.hiddenUntil : null,
  };
  await db
    .insert(goal)
    .values({ userId, startDay: context.today, ...values })
    .onConflictDoUpdate({ target: [goal.userId, goal.startDay], set: values });
}

type ChosenPace = Pick<GoalVersion, 'targetDay' | 'paceKind' | 'paceValue'>;

/** The pace and date of the plan chosen, or a `ValidationError` naming the box that stops it. */
function chosenPace(context: GoalContext, input: GoalChoice): ChosenPace {
  const { kind, choice, targetWeightKg } = input;
  if (kind === 'maintenance') {
    const { targetError } = planMaintenance(context, targetWeightKg);
    if (targetError !== null) throw new ValidationError({ targetWeightKg: targetError });
    return { targetDay: null, paceKind: 'fixed', paceValue: 0 };
  }
  const targetDay = choice === 'own' ? input.targetDay : null;
  const plan = (kind === 'muscle_gain' ? planMuscleGain : planFatLoss)(context, { targetWeightKg, targetDay });
  if (plan.targetError !== null) throw new ValidationError({ targetWeightKg: plan.targetError });
  if (plan.dateError !== null) throw new ValidationError({ targetDay: plan.dateError.text });
  const option = plan[choice];
  if (option === null) throw new ValidationError({ targetDay: 'Choose a date.' });
  return { targetDay: option.finishDay, paceKind: option.paceKind, paceValue: option.paceValue };
}

/**
 * Where the effort being saved began, when it goes on from an earlier version of the same kind. A
 * version saved today is about to be replaced, so one of another kind is looked past: changing the
 * kind and back on one day keeps the start.
 */
function effortCarriedOn(
  versions: GoalVersion[],
  kind: GoalKind,
  today: Day,
): { originDay: Day; originWeightKg: number } | null {
  const current = versions.at(-1);
  const from = current && current.kind !== kind && current.startDay === today ? versions.at(-2) : current;
  if (!from || from.kind !== kind || from.originDay === null || from.originWeightKg === null) return null;
  return { originDay: from.originDay, originWeightKg: from.originWeightKg };
}

/** The latest weighed weight on or before a day, or null when there was none. */
async function weightUpTo(db: Db, userId: string, day: Day): Promise<number | null> {
  const [row] = await db
    .select({ weightKg: weighIn.weightKg })
    .from(weighIn)
    .where(and(eq(weighIn.userId, userId), lte(weighIn.day, day)))
    .orderBy(desc(weighIn.day))
    .limit(1);
  return row?.weightKg ?? null;
}
