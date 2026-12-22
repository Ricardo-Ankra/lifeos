import { formatShortWeekday, type Day } from '@/domain/dates';
import type { MacroKey, WeekMacroSummary } from '@/domain/macros';

export const MACRO_LABELS: Record<MacroKey, string> = { proteinG: 'Protein', fatG: 'Fat', carbsG: 'Carbs' };

/** One macro's line in the Macros panel: grams eaten against the target, and what is left or over. */
export function macroRow(key: MacroKey, eaten: number, target: number) {
  const e = Math.round(eaten);
  const t = Math.round(target);
  const over = e > t;
  return {
    label: MACRO_LABELS[key],
    figure: `${e} / ${t} g`,
    end: over ? `${e - t} g over` : `${t - e} g left`,
    over,
    // Going over on protein is no harm; over on fat or carbs is.
    overIsBad: over && key !== 'proteinG',
    fill: target > 0 ? Math.min(1, eaten / target) : 0,
  };
}

/** One macro's lines in Macros so far: the daily average against the target, and the days on target. */
export function weekMacroLine(row: WeekMacroSummary['rows'][number], counted: number) {
  return {
    label: MACRO_LABELS[row.key],
    average: `avg ${Math.round(row.average)} g a day of ${Math.round(row.target)} g`,
    onTarget: `on target ${row.onTargetDays} of ${counted} ${counted === 1 ? 'day' : 'days'}`,
  };
}

/** The title of the week summary, from the first and last day it counts. */
export function soFarTitle(counted: Day[]): string {
  const first = formatShortWeekday(counted[0]);
  const last = formatShortWeekday(counted[counted.length - 1]);
  return counted.length === 1 ? `Macros so far (${first})` : `Macros so far (${first} to ${last})`;
}

/** Which days so far have nothing logged, or null when there are none. */
export function emptyDaysText(empty: Day[]): string | null {
  if (empty.length === 0) return null;
  const names = empty.map(formatShortWeekday);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${list} ${names.length === 1 ? 'has' : 'have'} nothing logged.`;
}
