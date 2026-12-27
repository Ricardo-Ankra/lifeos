import { daysBetween, formatDate, type Day } from '@/domain/dates';
import { formatEnergy, roundedEnergy, type EnergyUnit } from '@/domain/energy';
import type { GoalVersion } from '@/domain/goal';
import { LARGE_DEFICIT_KCAL, type PlanOption } from '@/domain/goal-plan';

/** A weight or pace without rounding noise: "72.5 kg", "0.98 kg". */
function kg(n: number): string {
  return `${Math.round(n * 100) / 100} kg`;
}

/** The goal in one line, for Settings. */
export function goalSummary(goal: GoalVersion | null): string {
  if (goal === null) return 'No goal set yet.';
  const pace = goal.paceKind === 'percent' ? `${goal.paceValue}% of your weight a week` : `${kg(goal.paceValue)} a week`;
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

/** "8 weeks from today", with "About" when it is not whole weeks. */
export function weeksAway(today: Day, day: Day): string {
  const days = daysBetween(today, day);
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} from today`;
  const weeks = Math.round(days / 7);
  const text = `${weeks} ${weeks === 1 ? 'week' : 'weeks'} from today`;
  return days % 7 === 0 ? text : `About ${text}`;
}
