import { daysBetween, formatDate, type Day } from '@/domain/dates';
import { formatEnergy, roundedEnergy, type EnergyUnit } from '@/domain/energy';
import { finishDay, type GoalVersion } from '@/domain/goal';
import { LARGE_DEFICIT_KCAL, type PlanOption } from '@/domain/goal-plan';
import { leanKg, type WeighIn } from '@/domain/targets';

/** A weight or pace without rounding noise: "72.5 kg", "0.98 kg". */
function kg(n: number): string {
  return `${Math.round(n * 100) / 100} kg`;
}

function paceText(goal: GoalVersion): string {
  return goal.paceKind === 'percent' ? `${goal.paceValue}% of your weight a week` : `${kg(goal.paceValue)} a week`;
}

/** The goal in one line, for Settings. */
export function goalSummary(goal: GoalVersion | null): string {
  if (goal === null) return 'No goal set yet.';
  const pace = paceText(goal);
  if (goal.targetWeightKg === null || goal.targetDay === null) return `Fat loss, ${pace}. No target weight yet.`;
  return `Fat loss to ${kg(goal.targetWeightKg)} by ${formatDate(goal.targetDay)}, ${pace}.`;
}

export type OptionText = {
  pace: string;
  by: string;
  deficit: string;
  food: string;
  exercise: string;
  weekly: string;
  eat: string;
  macros: string;
  warning: string | null;
};

/** One plan card in words, every energy figure rounded to 10 in the owner's unit. */
export function optionText(o: PlanOption, unit: EnergyUnit): OptionText {
  const unitName = unit === 'kj' ? 'kJ' : 'kcal';
  const deficit = roundedEnergy(o.deficitKcal, unit, 10);
  const food = roundedEnergy(o.fromFoodKcal, unit, 10);
  // Taken from the rounded figures so the three add up on screen. With a minimum at or above the
  // burn, food adds nothing and the exercise is more than the deficit, so it stands on its own.
  const exercise = food === 0 ? roundedEnergy(o.fromExerciseKcal, unit, 10) : deficit - food;
  const plain = (n: number) => `${new Intl.NumberFormat('en-US').format(n)} ${unitName}`;
  return {
    pace: o.paceKind === 'percent' ? `${o.paceValue}% a week, ${kg(o.paceKg)} at first` : `${kg(o.paceKg)} a week`,
    by: `There by ${formatDate(o.finishDay)}`,
    deficit: `${plain(deficit)} a day`,
    food: plain(food),
    exercise: plain(exercise),
    weekly: exercise === 0 ? 'None needed' : `${formatEnergy(o.fromExerciseKcal * 7, unit, 10)} a week`,
    eat: `${formatEnergy(o.eatKcal, unit, 10)} a day`,
    macros: `Protein ${o.macros.proteinG} g, fat ${o.macros.fatG} g, carbs ${o.macros.carbsG} g`,
    warning: warningText(o.warning, unit),
  };
}

function warningText(warning: PlanOption['warning'], unit: EnergyUnit): string | null {
  if (warning === 'over-1-percent') return 'Faster than 1% of your weight a week. More of the loss may be muscle.';
  if (warning === 'over-500') {
    return `Over ${formatEnergy(LARGE_DEFICIT_KCAL, unit, 10)} a day, so strength training and protein matter more.`;
  }
  return null;
}

/** Under the plan cards. An own date is a fixed pace, so its deficit does not fall with the weight. */
export function startingFiguresNote(hasOwnDate: boolean): string {
  return hasOwnDate
    ? 'These are the figures to start with. The recommended ones come down as your weight does. Your date keeps the same deficit to the end.'
    : 'These are the figures to start with. They come down as your weight does.';
}

/** "8 weeks from today", with "About" when it is not whole weeks. */
export function weeksAway(today: Day, day: Day): string {
  const days = daysBetween(today, day);
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} from today`;
  const weeks = Math.round(days / 7);
  const text = `${weeks} ${weeks === 1 ? 'week' : 'weeks'} from today`;
  return days % 7 === 0 ? text : `About ${text}`;
}

export type GoalCardText = {
  /** 0 to 1, or null with no target or no origin. */
  progress: number | null;
  from: string | null;
  to: string | null;
  headline: string;
  detail: string;
  body: string | null;
};

/** The goal card on Progress. `weighIns` is every weigh-in, earliest first. */
export function goalCardText(goal: GoalVersion, weighIns: WeighIn[], weightKg: number, today: Day): GoalCardText {
  const body = bodyLine(weighIns, goal.originDay);
  const { targetWeightKg: target, targetDay, originWeightKg: origin } = goal;
  if (target === null || targetDay === null) {
    return { progress: null, from: null, to: null, headline: `Losing ${paceText(goal)}`, detail: 'Set a target weight.', body };
  }
  const progress =
    origin === null || origin <= target ? null : Math.min(1, Math.max(0, (origin - weightKg) / (origin - target)));
  // 100% is kept for a weight at the target, not one that only rounds to it.
  const percent = progress === null ? null : progress === 1 ? 100 : Math.min(99, Math.round(progress * 100));
  return {
    progress,
    from: origin === null ? null : kg(origin),
    to: kg(target),
    headline: percent === null ? kg(weightKg) : `${kg(weightKg)}, ${percent}% there`,
    detail: goalDetail(goal, target, targetDay, weighIns, weightKg, today),
    body,
  };
}

function goalDetail(
  goal: GoalVersion,
  target: number,
  targetDay: Day,
  weighIns: WeighIn[],
  weightKg: number,
  today: Day,
): string {
  if (weightKg <= target) {
    const lastTwo = weighIns.slice(-2);
    // One weigh-in can be a dry day, so it takes two in a row.
    return lastTwo.length === 2 && lastTwo.every((w) => w.weightKg <= target)
      ? `You have reached ${kg(target)}.`
      : `One more weigh-in at ${kg(target)} or under and you are there.`;
  }
  if (today > targetDay) return `Your target date, ${formatDate(targetDay)}, has passed. Set a new one.`;
  // Counted from when the weight was taken: counting from today would lose a day every day until the next weigh-in.
  const weighedOn = weighIns.at(-1)?.day ?? goal.startDay;
  const finish = finishDay(goal, weightKg, target, weighedOn > goal.startDay ? weighedOn : goal.startDay);
  return `On course for ${formatDate(finish > today ? finish : today)}. Target ${formatDate(targetDay)}.`;
}

const tenths = (n: number) => Math.round(n * 10) / 10;

/** "Body fat 18.1% (down 1.9), lean 62.6 kg (down 1.4), muscle 35.4 kg", from the InBody readings. */
function bodyLine(weighIns: WeighIn[], originDay: Day | null): string | null {
  const parts = [
    bodyFigure('body fat', '%', weighIns, originDay, (w) => w.bodyFatPct ?? null),
    bodyFigure('lean', ' kg', weighIns, originDay, (w) =>
      typeof w.bodyFatPct === 'number' ? leanKg({ weightKg: w.weightKg, bodyFatPct: w.bodyFatPct }) : null,
    ),
    bodyFigure('muscle', ' kg', weighIns, originDay, (w) => w.muscleKg ?? null),
  ].filter((part) => part !== null);
  if (parts.length === 0) return null;
  const line = parts.join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** The latest reading of one figure, and its change since the first of this effort. */
function bodyFigure(
  name: string,
  unit: string,
  weighIns: WeighIn[],
  originDay: Day | null,
  read: (w: WeighIn) => number | null,
): string | null {
  const readings = weighIns.flatMap((w) => {
    const value = read(w);
    return value === null ? [] : [{ day: w.day, value: tenths(value) }];
  });
  const latest = readings.at(-1);
  if (!latest) return null;
  const first = originDay === null ? undefined : readings.find((r) => r.day >= originDay);
  const text = `${name} ${latest.value}${unit}`;
  if (!first || first === latest) return text;
  const change = tenths(latest.value - first.value);
  if (change === 0) return `${text} (no change)`;
  return `${text} (${change < 0 ? 'down' : 'up'} ${Math.abs(change)})`;
}
