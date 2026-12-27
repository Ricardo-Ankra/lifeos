import { addDays, daysBetween, formatDate, type Day } from './dates';
import {
  finishDay,
  MAX_LOSS_KG,
  MIN_LOSS_KG,
  paceKgPerWeek,
  RECOMMENDED_LOSS_PERCENT,
  withoutDust,
  type PaceKind,
} from './goal';
import { defaultMacros, weeklyTargetDeficit } from './targets';

export type TypedMacros = { proteinG: number | null; fatG: number | null; carbsG: number | null };

/** What the owner is starting from. Everything here is a figure for one day where that applies. */
export type GoalContext = {
  today: Day;
  weightKg: number;
  heightCm: number;
  baselineKcal: number;
  minimumKcal: number;
  typed: TypedMacros;
};

/** One way of reaching the target, in kcal a day at the weight now. */
export type PlanOption = {
  paceKind: PaceKind;
  paceValue: number;
  paceKg: number;
  finishDay: Day;
  deficitKcal: number;
  fromFoodKcal: number;
  fromExerciseKcal: number;
  eatKcal: number;
  /** Food stops at the minimum, so the rest of the deficit has to be exercise. */
  atMinimum: boolean;
  macros: { proteinG: number; fatG: number; carbsG: number };
  warning: 'over-1-percent' | 'over-500' | null;
};

export type FatLossPlan = {
  targetError: string | null;
  dateError: { text: string; offer: Day | null } | null;
  recommended: PlanOption | null;
  own: PlanOption | null;
};

const MIN_CHANGE_KG = 0.5;
const LOWEST_BMI = 18.5;
export const LARGE_DEFICIT_KCAL = 500;

/** Null means the box is empty: no error, and no card that needs it. NaN means typed but not a number. */
export function planFatLoss(
  ctx: GoalContext,
  input: { targetWeightKg: number | null; targetDay: Day | null },
): FatLossPlan {
  const none: FatLossPlan = { targetError: null, dateError: null, recommended: null, own: null };
  const { targetWeightKg, targetDay } = input;
  if (targetWeightKg === null) return none;
  const targetError = checkTarget(ctx, targetWeightKg);
  if (targetError !== null) return { ...none, targetError };

  const recommendedPace = { paceKind: 'percent' as const, paceValue: RECOMMENDED_LOSS_PERCENT };
  const recommended = option(ctx, recommendedPace, finishDay(recommendedPace, ctx.weightKg, targetWeightKg, ctx.today));
  if (targetDay === null) return { ...none, recommended };

  const toLose = ctx.weightKg - targetWeightKg;
  const dateError = checkDate(ctx.today, toLose, targetDay);
  if (dateError !== null) return { ...none, recommended, dateError };
  const paceValue = toLose / (daysBetween(ctx.today, targetDay) / 7);
  return { ...none, recommended, own: option(ctx, { paceKind: 'fixed', paceValue }, targetDay) };
}

function checkTarget(ctx: GoalContext, targetWeightKg: number): string | null {
  if (!Number.isFinite(targetWeightKg)) return 'Enter a target weight in kg.';
  if (withoutDust(ctx.weightKg - targetWeightKg) < MIN_CHANGE_KG) {
    return `Choose a target at least ${MIN_CHANGE_KG} kg below your weight now (${ctx.weightKg} kg).`;
  }
  // Rounded up to what the message can show, so the figure it names is one that is allowed.
  const lowest = Math.ceil(withoutDust(LOWEST_BMI * (ctx.heightCm / 100) ** 2 * 10)) / 10;
  if (targetWeightKg < lowest) return `The lowest healthy target for your height is ${lowest} kg.`;
  return null;
}

function checkDate(today: Day, toLoseKg: number, targetDay: Day): FatLossPlan['dateError'] {
  const days = daysBetween(today, targetDay);
  const fewest = Math.ceil(withoutDust((toLoseKg / MAX_LOSS_KG) * 7));
  if (days < fewest) {
    const offer = addDays(today, fewest);
    return { text: `That needs more than ${MAX_LOSS_KG} kg a week. The earliest date is ${formatDate(offer)}.`, offer };
  }
  const most = Math.floor(withoutDust((toLoseKg / MIN_LOSS_KG) * 7));
  if (days > most) {
    const offer = addDays(today, most);
    return { text: `That is slower than ${MIN_LOSS_KG} kg a week. The latest date is ${formatDate(offer)}.`, offer };
  }
  return null;
}

function option(ctx: GoalContext, pace: { paceKind: PaceKind; paceValue: number }, finish: Day): PlanOption {
  const paceKg = paceKgPerWeek(pace, ctx.weightKg);
  const deficitKcal = weeklyTargetDeficit(paceKg, 0) / 7;
  const wanted = ctx.baselineKcal - deficitKcal;
  const eatKcal = Math.max(wanted, ctx.minimumKcal);
  const defaults = defaultMacros(ctx.weightKg, eatKcal);
  return {
    ...pace,
    paceKg,
    finishDay: finish,
    deficitKcal,
    fromFoodKcal: Math.max(0, ctx.baselineKcal - eatKcal),
    fromExerciseKcal: Math.max(0, deficitKcal - (ctx.baselineKcal - eatKcal)),
    eatKcal,
    atMinimum: wanted < ctx.minimumKcal,
    macros: {
      proteinG: ctx.typed.proteinG ?? defaults.proteinG,
      fatG: ctx.typed.fatG ?? defaults.fatG,
      carbsG: ctx.typed.carbsG ?? defaults.carbsG,
    },
    warning: warningFor(paceKg, ctx.weightKg, deficitKcal),
  };
}

function warningFor(paceKg: number, weightKg: number, deficitKcal: number): PlanOption['warning'] {
  if (withoutDust(paceKg) > withoutDust(weightKg / 100)) return 'over-1-percent';
  return withoutDust(deficitKcal) > LARGE_DEFICIT_KCAL ? 'over-500' : null;
}
