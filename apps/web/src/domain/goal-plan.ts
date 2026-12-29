import { addDays, daysBetween, formatDate, type Day } from './dates';
import {
  finishDay,
  lossKgPerWeek,
  MAX_GAIN_PERCENT,
  MAX_LOSS_KG,
  MIN_GAIN_KG,
  MIN_LOSS_KG,
  paceKgPerWeek,
  RECOMMENDED_GAIN_PERCENT,
  RECOMMENDED_LOSS_PERCENT,
  withoutDust,
  type GoalKind,
  type PaceKind,
} from './goal';
import { defaultFibre, defaultMacros, weeklyTargetDeficit } from './targets';

export type TypedMacros = { proteinG: number | null; fatG: number | null; carbsG: number | null; fibreG: number | null };

/** What the owner is starting from. Everything here is a figure for one day where that applies. */
export type GoalContext = {
  today: Day;
  weightKg: number;
  heightCm: number;
  baselineKcal: number;
  minimumKcal: number;
  typed: TypedMacros;
};

/** The goals that move the weight, and so have a pace and a date. */
type ChangeKind = Exclude<GoalKind, 'maintenance'>;

/** One way of reaching the target, in kcal a day at the weight now. */
export type PlanOption = {
  kind: ChangeKind;
  paceKind: PaceKind;
  paceValue: number;
  paceKg: number;
  finishDay: Day;
  /** Below zero for a gain: the surplus. */
  deficitKcal: number;
  fromFoodKcal: number;
  fromExerciseKcal: number;
  eatKcal: number;
  /** Food stops at the minimum, so the rest of the deficit has to be exercise. */
  atMinimum: boolean;
  macros: { proteinG: number; fatG: number; carbsG: number; fibreG: number };
  warning: 'over-1-percent' | 'over-500' | null;
};

/** The two plan cards for a goal that moves the weight. */
export type WeightPlan = {
  targetError: string | null;
  dateError: { text: string; offer: Day | null } | null;
  recommended: PlanOption | null;
  own: PlanOption | null;
};

export type HoldPlan = {
  targetError: string | null;
  hold: { burnKcal: number; eatKcal: number; macros: PlanOption['macros'] } | null;
};

const MIN_CHANGE_KG = 0.5;
const LOWEST_BMI = 18.5;
/** Further away than this, eating at the burn would never get there. */
export const MAX_HOLD_GAP_KG = 3;
export const LARGE_DEFICIT_KCAL = 500;

type PlanInput = { targetWeightKg: number | null; targetDay: Day | null };

/** Null means the box is empty: no error, and no card that needs it. NaN means typed but not a number. */
export function planFatLoss(ctx: GoalContext, input: PlanInput): WeightPlan {
  return planChange(ctx, input, {
    kind: 'fat_loss',
    recommendedPercent: RECOMMENDED_LOSS_PERCENT,
    checkTarget: checkLossTarget,
    fastestKg: MAX_LOSS_KG,
    tooFast: `That needs more than ${MAX_LOSS_KG} kg a week.`,
    slowestKg: MIN_LOSS_KG,
  });
}

/** As `planFatLoss`, for a target above the weight now. */
export function planMuscleGain(ctx: GoalContext, input: PlanInput): WeightPlan {
  return planChange(ctx, input, {
    kind: 'muscle_gain',
    recommendedPercent: RECOMMENDED_GAIN_PERCENT,
    checkTarget: checkGainTarget,
    fastestKg: (ctx.weightKg * MAX_GAIN_PERCENT) / 100,
    tooFast: `That is faster than ${MAX_GAIN_PERCENT}% of your weight a week.`,
    slowestKg: MIN_GAIN_KG,
  });
}

/** Eating at the burn. The weight to hold only labels the goal, so it has to be close to the weight now. */
export function planMaintenance(ctx: GoalContext, targetWeightKg: number | null): HoldPlan {
  if (targetWeightKg === null) return { targetError: null, hold: null };
  if (!Number.isFinite(targetWeightKg)) return { targetError: 'Enter a weight in kg.', hold: null };
  if (withoutDust(Math.abs(targetWeightKg - ctx.weightKg)) > MAX_HOLD_GAP_KG) {
    return {
      targetError: `That is more than ${MAX_HOLD_GAP_KG} kg from your weight now (${ctx.weightKg} kg). Choose Lose fat or Build muscle to get there first.`,
      hold: null,
    };
  }
  const eatKcal = Math.max(ctx.baselineKcal, ctx.minimumKcal);
  return { targetError: null, hold: { burnKcal: ctx.baselineKcal, eatKcal, macros: macrosFor(ctx, eatKcal, 'maintenance') } };
}

type Rules = {
  kind: ChangeKind;
  recommendedPercent: number;
  checkTarget: (ctx: GoalContext, targetWeightKg: number) => string | null;
  fastestKg: number;
  tooFast: string;
  slowestKg: number;
};

function planChange(ctx: GoalContext, input: PlanInput, rules: Rules): WeightPlan {
  const none: WeightPlan = { targetError: null, dateError: null, recommended: null, own: null };
  const { targetWeightKg, targetDay } = input;
  const { kind } = rules;
  if (targetWeightKg === null) return none;
  const targetError = Number.isFinite(targetWeightKg)
    ? rules.checkTarget(ctx, targetWeightKg)
    : 'Enter a target weight in kg.';
  if (targetError !== null) return { ...none, targetError };

  const pace = { kind, paceKind: 'percent' as const, paceValue: rules.recommendedPercent };
  const recommended = option(ctx, pace, finishDay(pace, ctx.weightKg, targetWeightKg, ctx.today));
  if (targetDay === null) return { ...none, recommended };

  const change = Math.abs(ctx.weightKg - targetWeightKg);
  const dateError = checkDate(ctx.today, change, targetDay, rules);
  if (dateError !== null) return { ...none, recommended, dateError };
  const paceValue = change / (daysBetween(ctx.today, targetDay) / 7);
  return { ...none, recommended, own: option(ctx, { kind, paceKind: 'fixed', paceValue }, targetDay) };
}

function checkLossTarget(ctx: GoalContext, targetWeightKg: number): string | null {
  if (withoutDust(ctx.weightKg - targetWeightKg) < MIN_CHANGE_KG) {
    return `Choose a target at least ${MIN_CHANGE_KG} kg below your weight now (${ctx.weightKg} kg).`;
  }
  // Rounded up to what the message can show, so the figure it names is one that is allowed.
  const lowest = Math.ceil(withoutDust(LOWEST_BMI * (ctx.heightCm / 100) ** 2 * 10)) / 10;
  if (targetWeightKg < lowest) return `The lowest healthy target for your height is ${lowest} kg.`;
  return null;
}

function checkGainTarget(ctx: GoalContext, targetWeightKg: number): string | null {
  if (withoutDust(targetWeightKg - ctx.weightKg) >= MIN_CHANGE_KG) return null;
  return `Choose a target at least ${MIN_CHANGE_KG} kg above your weight now (${ctx.weightKg} kg).`;
}

function checkDate(today: Day, changeKg: number, targetDay: Day, rules: Rules): WeightPlan['dateError'] {
  const days = daysBetween(today, targetDay);
  const fewest = Math.ceil(withoutDust((changeKg / rules.fastestKg) * 7));
  if (days < fewest) {
    const offer = addDays(today, fewest);
    return { text: `${rules.tooFast} The earliest date is ${formatDate(offer)}.`, offer };
  }
  const most = Math.floor(withoutDust((changeKg / rules.slowestKg) * 7));
  if (days > most) {
    const offer = addDays(today, most);
    return { text: `That is slower than ${rules.slowestKg} kg a week. The latest date is ${formatDate(offer)}.`, offer };
  }
  return null;
}

function option(
  ctx: GoalContext,
  pace: { kind: ChangeKind; paceKind: PaceKind; paceValue: number },
  finish: Day,
): PlanOption {
  const paceKg = paceKgPerWeek(pace, ctx.weightKg);
  const deficitKcal = weeklyTargetDeficit(lossKgPerWeek(pace, ctx.weightKg), 0) / 7;
  const wanted = ctx.baselineKcal - deficitKcal;
  const eatKcal = Math.max(wanted, ctx.minimumKcal);
  const loss = pace.kind === 'fat_loss';
  return {
    ...pace,
    paceKg,
    finishDay: finish,
    deficitKcal,
    fromFoodKcal: loss ? Math.max(0, ctx.baselineKcal - eatKcal) : 0,
    fromExerciseKcal: loss ? Math.max(0, deficitKcal - (ctx.baselineKcal - eatKcal)) : 0,
    eatKcal,
    atMinimum: wanted < ctx.minimumKcal,
    macros: macrosFor(ctx, eatKcal, pace.kind),
    warning: loss ? warningFor(paceKg, ctx.weightKg, deficitKcal) : null,
  };
}

function macrosFor(ctx: GoalContext, eatKcal: number, kind: GoalKind): PlanOption['macros'] {
  const defaults = defaultMacros(ctx.weightKg, eatKcal, kind);
  return {
    proteinG: ctx.typed.proteinG ?? defaults.proteinG,
    fatG: ctx.typed.fatG ?? defaults.fatG,
    carbsG: ctx.typed.carbsG ?? defaults.carbsG,
    fibreG: ctx.typed.fibreG ?? defaultFibre(eatKcal),
  };
}

function warningFor(paceKg: number, weightKg: number, deficitKcal: number): PlanOption['warning'] {
  if (withoutDust(paceKg) > withoutDust(weightKg / 100)) return 'over-1-percent';
  return withoutDust(deficitKcal) > LARGE_DEFICIT_KCAL ? 'over-500' : null;
}
