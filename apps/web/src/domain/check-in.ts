import { addDays, daysBetween, type Day } from './dates';
import { finishDay, lossKgPerWeek, paceKgPerWeek, withoutDust, type GoalVersion } from './goal';
import { MAX_HOLD_GAP_KG, planFatLoss, planMaintenance, planMuscleGain, type GoalContext } from './goal-plan';
import { KCAL_PER_KG_FAT, leanKg, type WeighIn } from './targets';

/** Starting guesses from the design, in one place. */
export const CHECK_IN = {
  /** The first week of a goal is mostly water. */
  settleDays: 7,
  lookBackDays: 56,
  minWeighIns: 5,
  minSpanDays: 28,
  maxAgeDays: 10,
  maxUnloggedShare: 0.25,
  /** A gap counts once it is this many times its likely error. */
  errorFactor: 1.5,
  minNoiseKg: 0.6,
  maxStepKcal: 300,
  maxAdjustKcal: 500,
  lateDays: 14,
  leanReadings: 4,
  leanLossKg: 2,
  leanShare: 0.4,
  slowPercent: 0.5,
  waitDays: 14,
} as const;

/** One day of a logged balance. `automatic`: counted at the burn because nobody said otherwise. */
export type BalanceDay = { day: Day; deficitKcal: number; fullLog: boolean; automatic: boolean };

export type CheckIn =
  | { kind: 'reached'; targetWeightKg: number; canHold: boolean }
  | { kind: 'date_passed'; targetWeightKg: number; targetDay: Day }
  /** loggedKcal and gapKcal are deficits a day; changeKcal is what accepting adds to the burn. */
  | { kind: 'burn'; weeks: number; loggedKcal: number; gapKcal: number; changeKcal: number }
  /** day and paceKg are null when the trend is slower than a goal may be. */
  | { kind: 'late'; weeks: number; targetWeightKg: number; targetDay: Day; day: Day | null; paceKg: number | null }
  | { kind: 'lean'; since: Day; lostKg: number; leanLostKg: number; targetWeightKg: number | null; day: Day | null }
  | { kind: 'drifted'; targetWeightKg: number }
  | { kind: 'burn_limit' }
  | { kind: 'few_logs'; unlogged: number; days: number; scale: 'behind' | 'ahead' | 'moving' };

type Input = { goal: GoalVersion; weighIns: WeighIn[]; context: GoalContext; days: BalanceDay[] };

/** The weigh-ins a trend can be drawn through, or null while there are too few. */
function trendWeighIns(goal: GoalVersion, weighIns: WeighIn[], today: Day): WeighIn[] | null {
  const lookBack = addDays(today, -CHECK_IN.lookBackDays);
  const settled = goal.originDay === null ? lookBack : addDays(goal.originDay, CHECK_IN.settleDays);
  const from = settled > lookBack ? settled : lookBack;
  const used = weighIns.filter((w) => w.day >= from && w.day <= today);
  if (used.length < CHECK_IN.minWeighIns) return null;
  const last = used[used.length - 1];
  if (daysBetween(used[0].day, last.day) < CHECK_IN.minSpanDays) return null;
  return daysBetween(last.day, today) > CHECK_IN.maxAgeDays ? null : used;
}

/** The days whose balance the weigh-ins can be held against, or null while there are too few weigh-ins. */
export function balanceWindow(goal: GoalVersion, weighIns: WeighIn[], today: Day): { from: Day; to: Day } | null {
  const used = trendWeighIns(goal, weighIns, today);
  return used && { from: used[0].day, to: addDays(used[used.length - 1].day, -1) };
}

type Trend = {
  weeks: number;
  last: WeighIn;
  /** What the scale shows, in kcal a day. Below zero while the weight goes up. */
  deficitKcal: number;
  /** A difference from `deficitKcal` up to this size may be nothing but noise. */
  errorKcal: number;
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** A straight line through the weigh-ins, by least squares. */
function trend(used: WeighIn[]): Trend {
  const last = used[used.length - 1];
  const points = used.map((w) => ({ t: daysBetween(used[0].day, w.day), kg: w.weightKg }));
  const meanT = mean(points.map((p) => p.t));
  const meanKg = mean(points.map((p) => p.kg));
  const spread = points.reduce((sum, p) => sum + (p.t - meanT) ** 2, 0);
  const slope = points.reduce((sum, p) => sum + (p.t - meanT) * (p.kg - meanKg), 0) / spread;
  const scatter = points.reduce((sum, p) => sum + (p.kg - meanKg - slope * (p.t - meanT)) ** 2, 0);
  const noiseKg = Math.max(CHECK_IN.minNoiseKg, Math.sqrt(scatter / (points.length - 2)));
  return {
    weeks: Math.round(daysBetween(used[0].day, last.day) / 7),
    last,
    deficitKcal: -slope * KCAL_PER_KG_FAT,
    errorKcal: (CHECK_IN.errorFactor * noiseKg * KCAL_PER_KG_FAT) / Math.sqrt(spread),
  };
}

function isAtTarget(goal: GoalVersion, target: number, weightKg: number): boolean {
  return goal.kind === 'muscle_gain' ? weightKg >= target : weightKg <= target;
}

/** One weigh-in can be a dry day, so it takes two in a row to be there. */
function reachedOrPassed({ goal, weighIns, context }: Input): CheckIn | null {
  const { targetWeightKg, targetDay } = goal;
  if (goal.kind === 'maintenance' || targetWeightKg === null) return null;
  const lastTwo = weighIns.slice(-2);
  if (lastTwo.length === 2 && lastTwo.every((w) => isAtTarget(goal, targetWeightKg, w.weightKg))) {
    return { kind: 'reached', targetWeightKg, canHold: planMaintenance(context, targetWeightKg).targetError === null };
  }
  const passed = targetDay !== null && targetDay < context.today;
  return passed && !isAtTarget(goal, targetWeightKg, context.weightKg)
    ? { kind: 'date_passed', targetWeightKg, targetDay }
    : null;
}

type Gap = { loggedKcal: number; gapKcal: number; counts: boolean };

/** The logged balance against the scale: once over every day, and once without the days that are a guess. */
function balanceGaps(days: BalanceDay[], scale: Trend): [Gap, Gap] {
  const gapOver = (counted: BalanceDay[]): Gap => {
    const loggedKcal = mean(counted.map((d) => d.deficitKcal));
    const gapKcal = loggedKcal - scale.deficitKcal;
    return { loggedKcal, gapKcal, counts: Math.abs(gapKcal) > scale.errorKcal };
  };
  return [gapOver(days), gapOver(days.filter((d) => !d.automatic))];
}

const within = (n: number, limit: number) => Math.min(limit, Math.max(-limit, n));

/** The burn change both gaps ask for, by the smaller one. */
function burnGap(goal: GoalVersion, [all, known]: [Gap, Gap], weeks: number): CheckIn | null {
  if (!all.counts || !known.counts || all.gapKcal > 0 !== known.gapKcal > 0) return null;
  const { loggedKcal, gapKcal } = Math.abs(known.gapKcal) < Math.abs(all.gapKcal) ? known : all;
  const step = within(-Math.round(gapKcal / 10) * 10, CHECK_IN.maxStepKcal);
  const changeKcal = within(goal.burnAdjustKcal + step, CHECK_IN.maxAdjustKcal) - goal.burnAdjustKcal;
  return changeKcal === 0 ? { kind: 'burn_limit' } : { kind: 'burn', weeks, loggedKcal, gapKcal, changeKcal };
}

/** The day the target is reached from the last weigh-in at a daily deficit, or null when it never is. */
function arrivalDay(goal: GoalVersion, target: number, last: WeighIn, deficitKcal: number): Day | null {
  const kgPerDay = deficitKcal / KCAL_PER_KG_FAT;
  const toLose = last.weightKg - target;
  // Both down or both up, or the target only gets further away.
  if (toLose * kgPerDay <= 0) return null;
  return addDays(last.day, Math.ceil(withoutDust(toLose / kgPerDay)));
}

/** The scale and the log agree, and both say the date will be missed. */
function lateDate({ goal, context }: Input, gaps: [Gap, Gap], scale: Trend): CheckIn | null {
  const { targetWeightKg, targetDay } = goal;
  if (goal.kind === 'maintenance' || targetWeightKg === null || targetDay === null) return null;
  if (gaps.some((g) => g.counts) || isAtTarget(goal, targetWeightKg, context.weightKg)) return null;
  const latest = addDays(targetDay, CHECK_IN.lateDays);
  const arrivals = [scale.deficitKcal, ...gaps.map((g) => g.loggedKcal)].map((kcal) =>
    arrivalDay(goal, targetWeightKg, scale.last, kcal),
  );
  if (arrivals.some((day) => day !== null && day <= latest)) return null;

  const plan = (goal.kind === 'muscle_gain' ? planMuscleGain : planFatLoss)(context, { targetWeightKg, targetDay: arrivals[0] });
  // So close to the target that the Goal screen would take no date for it either.
  if (plan.targetError !== null) return null;
  const late = { kind: 'late' as const, weeks: scale.weeks, targetWeightKg, targetDay };
  if (plan.own !== null) return { ...late, day: plan.own.finishDay, paceKg: plan.own.paceValue };
  // Refused as too fast, when the last weigh-in is some days old: the next one settles it.
  const offer = plan.dateError?.offer ?? null;
  if (arrivals[0] !== null && offer !== null && offer > arrivals[0]) return null;
  return { ...late, day: null, paceKg: null };
}

/** Too much of a fat loss being lean mass, by the first two InBody readings against the last two. */
function leanLoss({ goal, weighIns, context }: Input): CheckIn | null {
  if (goal.kind !== 'fat_loss') return null;
  const { targetWeightKg } = goal;
  if (targetWeightKg !== null && isAtTarget(goal, targetWeightKg, context.weightKg)) return null;
  const pacePercent = (paceKgPerWeek(goal, context.weightKg) / context.weightKg) * 100;
  if (withoutDust(pacePercent) <= CHECK_IN.slowPercent) return null;

  // No look-back limit from a known start, or monthly scans would never be enough.
  const from =
    goal.originDay === null
      ? addDays(context.today, -CHECK_IN.lookBackDays)
      : addDays(goal.originDay, CHECK_IN.settleDays);
  const readings = weighIns.flatMap(({ day, weightKg, bodyFatPct }) =>
    day >= from && typeof bodyFatPct === 'number' ? [{ day, weightKg, lean: leanKg({ weightKg, bodyFatPct }) }] : [],
  );
  if (readings.length < CHECK_IN.leanReadings) return null;
  if (daysBetween(readings[0].day, readings[readings.length - 1].day) < CHECK_IN.minSpanDays) return null;

  const change = (read: (r: (typeof readings)[number]) => number) =>
    mean(readings.slice(0, 2).map(read)) - mean(readings.slice(-2).map(read));
  const lostKg = change((r) => r.weightKg);
  const leanLostKg = change((r) => r.lean);
  if (withoutDust(lostKg) < CHECK_IN.leanLossKg || leanLostKg / lostKg <= CHECK_IN.leanShare) return null;
  const slow = { kind: goal.kind, paceKind: 'percent', paceValue: CHECK_IN.slowPercent } as const;
  return {
    kind: 'lean',
    since: readings[0].day,
    lostKg,
    leanLostKg,
    targetWeightKg,
    day: targetWeightKg === null ? null : finishDay(slow, context.weightKg, targetWeightKg, context.today),
  };
}

/** Too few full logs to explain a scale that is off the goal's own pace. */
function offPlan({ goal, context, days }: Input, unlogged: number, scale: Trend): CheckIn | null {
  const planned = (lossKgPerWeek(goal, context.weightKg) * KCAL_PER_KG_FAT) / 7;
  const over = scale.deficitKcal - planned;
  if (Math.abs(over) <= scale.errorKcal) return null;
  const ahead = goal.kind === 'muscle_gain' ? over < 0 : over > 0;
  return {
    kind: 'few_logs',
    unlogged,
    days: days.length,
    scale: goal.kind === 'maintenance' ? 'moving' : ahead ? 'ahead' : 'behind',
  };
}

function drifted({ goal, weighIns }: Input): CheckIn | null {
  const { targetWeightKg } = goal;
  if (goal.kind !== 'maintenance' || targetWeightKg === null) return null;
  const over = weighIns.slice(-2).map((w) => withoutDust(w.weightKg - targetWeightKg));
  const sameSide = over.every((kg) => kg > MAX_HOLD_GAP_KG) || over.every((kg) => kg < -MAX_HOLD_GAP_KG);
  return over.length === 2 && sameSide ? { kind: 'drifted', targetWeightKg } : null;
}

/** The one thing worth saying now. `weighIns` is every weigh-in, earliest first; `days` fills `balanceWindow`. */
export function findCheckIn(input: Input): CheckIn | null {
  const { goal, weighIns, context, days } = input;
  if (goal.hiddenUntil !== null && goal.hiddenUntil > context.today) return null;
  const done = reachedOrPassed(input);
  if (done) return done;

  // Something to say only when there is nothing to suggest.
  let note: CheckIn | null = null;
  const used = trendWeighIns(goal, weighIns, context.today);
  if (used && days.length > 0) {
    const scale = trend(used);
    const unlogged = days.filter((d) => !d.fullLog).length;
    if (unlogged / days.length > CHECK_IN.maxUnloggedShare) {
      note = offPlan(input, unlogged, scale);
    } else {
      const gaps = balanceGaps(days, scale);
      const burn = burnGap(goal, gaps, scale.weeks);
      if (burn?.kind === 'burn') return burn;
      note = burn;
      const found = lateDate(input, gaps, scale) ?? leanLoss(input);
      if (found) return found;
    }
  }
  return drifted(input) ?? note;
}
