import { addDays, type Day } from './dates';

export const GOAL_KINDS = ['fat_loss', 'maintenance', 'muscle_gain'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export const PACE_KINDS = ['percent', 'fixed'] as const;
export type PaceKind = (typeof PACE_KINDS)[number];

/** A goal as it stood from one day on. A later change is a new version; this one stays. */
export type GoalVersion = {
  kind: GoalKind;
  startDay: Day;
  /** Where this effort began; progress is measured from here. */
  originDay: Day | null;
  originWeightKg: number | null;
  targetWeightKg: number | null;
  targetDay: Day | null;
  paceKind: PaceKind;
  /** Percent of body weight a week, or kg a week. */
  paceValue: number;
  /** kcal a day added to the estimated burn, or taken off when below zero. Only an accepted suggestion changes it. */
  burnAdjustKcal: number;
  /** The first day a suggestion may show again, or null. */
  hiddenUntil: Day | null;
};

export const RECOMMENDED_LOSS_PERCENT = 0.7;
export const MAX_LOSS_KG = 1;
export const MIN_LOSS_KG = 0.25;
export const RECOMMENDED_GAIN_PERCENT = 0.25;
export const MAX_GAIN_PERCENT = 0.5;
export const MIN_GAIN_KG = 0.1;

type Pace = Pick<GoalVersion, 'paceKind' | 'paceValue'>;
type KindPace = Pace & Pick<GoalVersion, 'kind'>;

/** Drops floating-point dust, so 56.00000000000001 days does not round up to 57. */
export function withoutDust(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** The size of the weekly change, whichever way the goal goes. */
export function paceKgPerWeek(g: Pace, weightKg: number): number {
  return g.paceKind === 'fixed' ? g.paceValue : Math.min(MAX_LOSS_KG, (weightKg * g.paceValue) / 100);
}

/** What the goal takes off a week, in kg: nothing for maintenance, and less than nothing for a gain. */
export function lossKgPerWeek(g: KindPace, weightKg: number): number {
  if (g.kind === 'maintenance') return 0;
  const pace = paceKgPerWeek(g, weightKg);
  return g.kind === 'muscle_gain' ? -pace : pace;
}

/** The version a week is judged by: the latest started by its Sunday, else the first there is. */
export function goalInForce(versions: GoalVersion[], weekStart: Day): GoalVersion | null {
  const sunday = addDays(weekStart, 6);
  const ordered = [...versions].sort((a, b) => a.startDay.localeCompare(b.startDay));
  return ordered.filter((v) => v.startDay <= sunday).at(-1) ?? ordered[0] ?? null;
}

/** The day the target is reached from `weightKg` on `today`; `today` when already there. */
export function finishDay(g: KindPace, weightKg: number, targetKg: number, today: Day): Day {
  const gaining = g.kind === 'muscle_gain';
  if (gaining ? weightKg >= targetKg : weightKg <= targetKg) return today;
  const weeks = gaining ? weeksToGain(g, weightKg, targetKg) : weeksToLose(g, weightKg, targetKg);
  return addDays(today, Math.ceil(withoutDust(weeks * 7)));
}

function weeksToGain(g: Pace, weightKg: number, targetKg: number): number {
  if (g.paceKind === 'fixed') return (targetKg - weightKg) / g.paceValue;
  return Math.log(targetKg / weightKg) / Math.log(1 + g.paceValue / 100);
}

function weeksToLose(g: Pace, weightKg: number, targetKg: number): number {
  if (g.paceKind === 'fixed') return (weightKg - targetKg) / g.paceValue;
  // Above this weight the percentage is capped, so the loss is a steady 1 kg a week.
  const cappedAbove = (MAX_LOSS_KG * 100) / g.paceValue;
  const cappedKg = Math.max(0, weightKg - Math.max(targetKg, cappedAbove));
  const from = weightKg - cappedKg;
  return cappedKg / MAX_LOSS_KG + Math.log(targetKg / from) / Math.log(1 - g.paceValue / 100);
}
