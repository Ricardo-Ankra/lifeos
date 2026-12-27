import { and, asc, desc, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@/db/client';
import { goal, weighIn } from '@/db/schema';
import { logDayFor, weekStartOf, type Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { GoalVersion } from '@/domain/goal';
import { planFatLoss, type GoalContext } from '@/domain/goal-plan';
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
  return {
    status: 'ok',
    context: {
      today,
      weightKg: body.weightKg,
      heightCm: body.heightCm,
      baselineKcal: body.baselineKcal,
      minimumKcal: body.floorKcal,
      typed: { proteinG: profile.proteinG, fatG: profile.fatG, carbsG: profile.carbsG },
    },
    current: (await listGoals(db, userId)).at(-1) ?? null,
    weighedOn: body.weighedOn,
    energyUnit: profile.energyUnit,
  };
}

export type GoalChoice = { choice: 'recommended' | 'own'; targetWeightKg: number; targetDay: Day | null };

const choiceSchema = z.object({
  choice: z.enum(['recommended', 'own'], { error: 'Choose the recommended plan or your own date.' }),
  targetWeightKg: z.number({ error: 'Enter a target weight in kg.' }),
  targetDay: dayString.nullable(),
});

/**
 * Saves one of the two plans the Goal screen shows as a new version, worked out again from
 * today's figures: the screen may have been open since yesterday.
 */
export async function saveGoal(db: Db, userId: string, input: GoalChoice, now: Date): Promise<void> {
  const parsed = choiceSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError(zodFields(parsed.error));
  const { choice, targetWeightKg } = parsed.data;
  const targetDay = choice === 'own' ? parsed.data.targetDay : null;

  const screen = await loadGoalScreen(db, userId, now);
  if (screen.status === 'incomplete') {
    throw new ValidationError({ form: 'Finish your profile in Settings before setting a goal.' });
  }
  const { context, current } = screen;
  const plan = planFatLoss(context, { targetWeightKg, targetDay });
  if (plan.targetError !== null) throw new ValidationError({ targetWeightKg: plan.targetError });
  if (plan.dateError !== null) throw new ValidationError({ targetDay: plan.dateError.text });
  const option = plan[choice];
  if (option === null) throw new ValidationError({ targetDay: 'Choose a date.' });

  // The same effort carries on through a change of target or pace, so progress keeps its start.
  const carriesOn = current?.kind === 'fat_loss' && current.originDay !== null && current.originWeightKg !== null;
  // Read again, so a first weight that was mistyped and since corrected does not stay as the start.
  const originWeightKg = carriesOn
    ? ((await weightUpTo(db, userId, current.originDay!)) ??
      (await getProfile(db, userId)).startWeightKg ??
      current.originWeightKg)
    : context.weightKg;
  const values = {
    kind: 'fat_loss' as const,
    originDay: carriesOn ? current.originDay : context.today,
    originWeightKg,
    targetWeightKg,
    targetDay: option.finishDay,
    paceKind: option.paceKind,
    paceValue: option.paceValue,
  };
  await db
    .insert(goal)
    .values({ userId, startDay: context.today, ...values })
    .onConflictDoUpdate({ target: [goal.userId, goal.startDay], set: values });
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
