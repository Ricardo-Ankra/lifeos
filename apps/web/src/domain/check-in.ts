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
  /** A gap or a delay counts once it is this many times its likely error. */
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
  /** lowered: the adjustment is at its lowest, and the log still shows more loss than the scale. */
  | { kind: 'burn_limit'; lowered: boolean }
  | { kind: 'few_logs'; unlogged: number; days: number; scale: 'behind' | 'ahead' | 'moving' };

type Input = { goal: GoalVersion; weighIns: WeighIn[]; context: GoalContext; days: BalanceDay[] };

/** The weigh-ins a trend can be drawn through, or null while there are too few. `since` leaves out any before it. */
function trendWeighIns(goal: GoalVersion, weighIns: WeighIn[], today: Day, since?: Day): WeighIn[] | null {
  const from = [
    addDays(today, -CHECK_IN.lookBackDays),
    ...(goal.originDay === null ? [] : [addDays(goal.originDay, CHECK_IN.settleDays)]),
    ...(since === undefined ? [] : [since]),
  ].reduce((a, b) => (a > b ? a : b));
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

/** A stretch of weigh-ins, and the days between the first and the last. */
type Evidence = { weeks: number; weighIns: WeighIn[]; days: BalanceDay[]; unlogged: number; enoughLogged: boolean };

function gather({ goal, weighIns, context, days }: Input, since?: Day): Evidence | null {
  const used = trendWeighIns(goal, weighIns, context.today, since);
  if (used === null) return null;
  const [first, last] = [used[0].day, used[used.length - 1].day];
  const between = days.filter((d) => d.day >= first && d.day < last);
  if (between.length === 0) return null;
  const unlogged = between.filter((d) => !d.fullLog).length;
  return {
    weeks: Math.round(daysBetween(first, last) / 7),
    weighIns: used,
    days: between,
    unlogged,
    enoughLogged: unlogged / between.length <= CHECK_IN.maxUnloggedShare,
  };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** `slopeError` and `endError` are as far out as noise may put them: a difference has to be larger to count. */
type Line = { slope: number; slopeError: number; end: number; endError: number };

/** A straight line by least squares through a figure in kg for each weigh-in. */
function lineThrough(weighIns: WeighIn[], kgOf: (w: WeighIn) => number): Line {
  const points = weighIns.map((w) => ({ t: daysBetween(weighIns[0].day, w.day), kg: kgOf(w) }));
  const meanT = mean(points.map((p) => p.t));
  const meanKg = mean(points.map((p) => p.kg));
  const spread = points.reduce((sum, p) => sum + (p.t - meanT) ** 2, 0);
  const slope = points.reduce((sum, p) => sum + (p.t - meanT) * (p.kg - meanKg), 0) / spread;
  const scatter = points.reduce((sum, p) => sum + (p.kg - meanKg - slope * (p.t - meanT)) ** 2, 0);
  const noiseKg = Math.max(CHECK_IN.minNoiseKg, Math.sqrt(scatter / (points.length - 2)));
  const toEnd = points[points.length - 1].t - meanT;
  return {
    slope,
    slopeError: (CHECK_IN.errorFactor * noiseKg) / Math.sqrt(spread),
    end: meanKg + slope * toEnd,
    endError: CHECK_IN.errorFactor * noiseKg * Math.sqrt(1 / points.length + toEnd ** 2 / spread),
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

/** All in deficits a day but the last two: the weight on the last day by the line, and how far out that may be. */
type Balance = { loggedKcal: number; gapKcal: number; counts: boolean; scaleKcal: number; lastKg: number; lastErrorKg: number };

/**
 * The logged balance against the scale. Each weigh-in has the loss logged up to then put back, so
 * a log that explains the scale leaves a level line, however unevenly the days went, and the slope
 * left over is the gap.
 */
function balanceOf({ weighIns, days }: Evidence, leaveOutGuesses: boolean): Balance {
  const loggedKcal = mean(days.filter((d) => !(leaveOutGuesses && d.automatic)).map((d) => d.deficitKcal));
  // A day left out counts as the average of the rest.
  const deficitOf = (d: BalanceDay) => (leaveOutGuesses && d.automatic ? loggedKcal : d.deficitKcal);
  const loggedKg = (upTo: Day) =>
    days.reduce((sum, d) => (d.day < upTo ? sum + deficitOf(d) : sum), 0) / KCAL_PER_KG_FAT;
  const line = lineThrough(weighIns, (w) => w.weightKg + loggedKg(w.day));
  const gapKcal = line.slope * KCAL_PER_KG_FAT;
  return {
    loggedKcal,
    gapKcal,
    counts: Math.abs(line.slope) > line.slopeError,
    scaleKcal: loggedKcal - gapKcal,
    lastKg: line.end - loggedKg(weighIns[weighIns.length - 1].day),
    lastErrorKg: line.endError,
  };
}

/** Days counted on the automatic rule are a guess, so the balance is worked out with them and without. */
type Balances = [all: Balance, known: Balance];
const balancesOf = (evidence: Evidence): Balances => [balanceOf(evidence, false), balanceOf(evidence, true)];

const within = (n: number, limit: number) => Math.min(limit, Math.max(-limit, n));

/** The burn change both gaps ask for, by the smaller one. */
function burnGap(goal: GoalVersion, [all, known]: Balances, weeks: number): CheckIn | null {
  if (!all.counts || !known.counts || all.gapKcal > 0 !== known.gapKcal > 0) return null;
  const { loggedKcal, gapKcal } = Math.abs(known.gapKcal) < Math.abs(all.gapKcal) ? known : all;
  const step = within(-Math.round(gapKcal / 10) * 10, CHECK_IN.maxStepKcal);
  const changeKcal = within(goal.burnAdjustKcal + step, CHECK_IN.maxAdjustKcal) - goal.burnAdjustKcal;
  return changeKcal === 0 ? { kind: 'burn_limit', lowered: goal.burnAdjustKcal < 0 } : { kind: 'burn', weeks, loggedKcal, gapKcal, changeKcal };
}

/** The scale and the log agree, and both say the date will be missed by more than the scale's own noise. */
function lateDate({ goal, context }: Input, { weeks, weighIns }: Evidence, balances: Balances): CheckIn | null {
  const { targetWeightKg, targetDay } = goal;
  if (goal.kind === 'maintenance' || targetWeightKg === null || targetDay === null) return null;
  if (balances.some((b) => b.counts) || isAtTarget(goal, targetWeightKg, context.weightKg)) return null;

  const [{ scaleKcal, lastKg, lastErrorKg }] = balances;
  const lastDay = weighIns[weighIns.length - 1].day;
  const direction = goal.kind === 'muscle_gain' ? -1 : 1;
  const toGoKg = (lastKg - targetWeightKg) * direction;
  const kgPerDay = (deficitKcal: number) => (deficitKcal * direction) / KCAL_PER_KG_FAT;
  const daysLeft = daysBetween(lastDay, targetDay) + CHECK_IN.lateDays;
  const short = [scaleKcal, ...balances.map((b) => b.loggedKcal)].map((kcal) => toGoKg - kgPerDay(kcal) * daysLeft);
  if (short.some((kg) => kg <= lastErrorKg)) return null;

  const pace = kgPerDay(scaleKcal);
  const arrival = pace > 0 ? addDays(lastDay, Math.ceil(withoutDust(toGoKg / pace))) : null;
  // From the line and not the last weigh-in, which may be a dry or a watery one.
  const plan = (goal.kind === 'muscle_gain' ? planMuscleGain : planFatLoss)(
    { ...context, weightKg: lastKg },
    { targetWeightKg, targetDay: arrival },
  );
  // So close to the target that the Goal screen would take no date for it either.
  if (plan.targetError !== null) return null;
  const late = { kind: 'late' as const, weeks, targetWeightKg, targetDay };
  if (plan.own !== null) return { ...late, day: plan.own.finishDay, paceKg: plan.own.paceValue };
  // Refused as too fast, when the last weigh-in is some days old: the next one settles it.
  const offer = plan.dateError?.offer ?? null;
  if (arrival !== null && offer !== null && offer > arrival) return null;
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
function offPlan({ goal, context }: Input, { weighIns, days, unlogged }: Evidence): CheckIn | null {
  const line = lineThrough(weighIns, (w) => w.weightKg);
  // Below zero when the weight goes down less than planned, or up more.
  const over = -line.slope - lossKgPerWeek(goal, context.weightKg) / 7;
  if (Math.abs(over) <= line.slopeError) return null;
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
  const { goal, context } = input;
  if (goal.hiddenUntil !== null && goal.hiddenUntil > context.today) return null;
  const done = reachedOrPassed(input);
  if (done) return done;

  // Something to say only when there is nothing to suggest.
  let note: CheckIn | null = null;
  // The burn is about the person, so it takes every week there is.
  const person = gather(input);
  const personBalances = person?.enoughLogged ? balancesOf(person) : null;
  if (person && personBalances) {
    const burn = burnGap(goal, personBalances, person.weeks);
    if (burn?.kind === 'burn') return burn;
    note = burn;
  }
  // Whether the plan is kept is only for the weeks since it was last changed to say.
  const plan = gather(input, goal.startDay);
  if (plan?.enoughLogged) {
    const agrees = !personBalances?.some((b) => b.counts);
    const late = agrees ? lateDate(input, plan, balancesOf(plan)) : null;
    if (late) return late;
  } else if (plan) {
    note ??= offPlan(input, plan);
  }
  const lean = personBalances ? leanLoss(input) : null;
  return lean ?? drifted(input) ?? note;
}
