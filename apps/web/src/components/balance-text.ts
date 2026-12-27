import { roundedEnergy, type EnergyUnit } from '@/domain/energy';
import { onTargetBalance, type DayOutlook, type DayResult, type WeekBalance, type WeekForecast } from '@/domain/forecast';
import { figure, STRIP_GAP, unitNameOf, withUnit } from './figure-text';
import type { DayHeadline, StripLine } from './forecast-strip-lines';

/**
 * The day and week in words for maintenance and muscle gain. Both keep a balance against the
 * burn, where either direction matters, so nothing here speaks of a deficit or of catching up.
 */

/** A week that has a balance: maintenance or gain. */
export type BalanceForecast = WeekForecast & { balance: WeekBalance };

export function hasBalance(f: WeekForecast): f is BalanceForecast {
  return f.balance !== null;
}

/** Intake over the burn as shown: rounded to 10 in the owner's unit, below zero when under. */
const shown = (kcal: number, unit: EnergyUnit) => roundedEnergy(kcal, unit, 10);

function averageText(overKcal: number, unit: EnergyUnit): string {
  const n = shown(overKcal, unit);
  if (n === 0) return 'matching your burn';
  return `${figure(overKcal, unit)} a day ${n > 0 ? 'over' : 'under'} your burn`;
}

export function balanceStripLines(f: BalanceForecast, unit: EnergyUnit, header: string): StripLine[] {
  const target =
    f.kind === 'maintenance' ? 'Target: match your burn' : `Target surplus ${withUnit(-f.targetDeficit, unit)}`;
  const lines: StripLine[] = [{ label: 'This week', text: `${target}${STRIP_GAP}${header}` }];
  const { average } = f.balance;
  if (isDone(f)) lines.push({ label: 'Final', text: balanceFinalText(f, unit) });
  else if (average !== null) lines.push({ label: 'So far', text: averageText(average, unit) });
  return lines;
}

export const isDone = (f: WeekForecast) => f.days.every((d) => d.status === 'past');

export function balanceProjectedText(f: BalanceForecast, unit: EnergyUnit): string {
  return averageText(f.balance.projected, unit);
}

/** A finished week: the average against the burn, or the week's surplus against its target. */
export function balanceFinalText(f: BalanceForecast, unit: EnergyUnit): string {
  const { projected } = f.balance;
  if (f.kind === 'maintenance') return averageText(projected, unit);
  const total = projected * 7;
  const target = figure(f.targetDeficit, unit);
  return shown(total, unit) < 0
    ? `${figure(total, unit)} under your burn, against ${target} surplus`
    : `${figure(total, unit)} of ${target} surplus`;
}

/** The status pill: on target, or how far off the days so far are in all. */
export function balanceStatus(f: BalanceForecast, unit: EnergyUnit): { tone: 'ahead' | 'behind'; text: string } {
  const { average, target, days } = f.balance;
  if (average === null || onTargetBalance(average - target)) return { tone: 'ahead', text: 'On target' };
  const off = (average - target) * days;
  const against = f.kind === 'maintenance' ? 'this week' : 'target';
  return { tone: 'behind', text: `${figure(off, unit)} ${off > 0 ? 'over' : 'under'} ${against}` };
}

/** Today in words. The day counts at no less than its goal intake, so it is never under its target. */
export function balanceDayHeadline(o: DayOutlook, unit: EnergyUnit): DayHeadline {
  const holding = o.kind === 'maintenance';
  const over = -o.deficit;
  // A minimum above the goal is what the day aims for, so it is not held against it.
  const overTarget = over + o.target - (o.guardGap ?? 0);
  const onTarget = onTargetBalance(overTarget);
  const amount = `${figure(over, unit)} ${unitNameOf(unit)}`;
  const target = holding ? 'Target: match your burn' : `Target ${figure(o.target, unit)}`;
  const aim = o.guardGap !== null ? 'minimum' : holding ? 'burn' : 'target';

  let headline = `${amount} surplus today`;
  if (holding) headline = shown(over, unit) > 0 ? `${amount} over your burn today` : 'At your burn today';
  return {
    tone: onTarget ? 'on' : 'over',
    headline,
    detail: `${target} · ${onTarget ? 'on target' : `${figure(overTarget, unit)} over`}`,
    room: shown(o.room, unit) > 0 ? `${withUnit(o.room, unit)} left to reach your ${aim}` : `You have reached your ${aim}`,
    guard:
      o.guardGap === null
        ? null
        : `Your minimum of ${withUnit(o.goalIntake, unit)} is above this goal, so today aims for your minimum.`,
    light: null,
  };
}

/** A day gone by. `warn` when it is further from the target than counts as on target. */
export function balancePastDay(
  d: DayResult,
  f: BalanceForecast,
  unit: EnergyUnit,
): { headline: string; value: string; label: string; warn: boolean } {
  const over = -d.deficit;
  const n = shown(over, unit);
  const amount = figure(over, unit);
  const withName = `${amount} ${unitNameOf(unit)}`;
  const warn = !onTargetBalance(over - f.balance.target);
  if (n === 0) {
    const headline = f.kind === 'maintenance' ? 'Matched your burn' : 'No surplus';
    return { headline, value: '0', label: 'matched your burn', warn };
  }
  if (n < 0) {
    return { headline: `${withName} under your burn`, value: `-${amount}`, label: `${amount} under your burn`, warn };
  }
  const headline = f.kind === 'maintenance' ? `${withName} over your burn` : `${withName} surplus`;
  return { headline, value: `+${amount}`, label: `${amount} over your burn`, warn };
}
