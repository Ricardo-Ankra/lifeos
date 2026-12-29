import { formatShortWeekday, type Day } from '@/domain/dates';
import { fibreState, type TotalFibre } from '@/domain/fibre';
import type { DayFibre, MacroKey, WeekFibre, WeekMacroSummary } from '@/domain/macros';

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

/** "8", "at least 8" or "not known". */
function fibreFigure(total: TotalFibre): string {
  const state = fibreState(total);
  if (state === 'unknown') return 'not known';
  return `${state === 'partly' ? 'at least ' : ''}${Math.round(total.fibreG)}`;
}

/** Fibre's line in the Macros panel. It is a minimum, so going over is never marked as bad. */
export function fibreRow(
  day: DayFibre,
  target: number,
): { label: 'Fibre'; figure: string; meter: string; end: string | null; fill: number } {
  const figure = fibreFigure(day);
  const t = Math.round(target);
  if (fibreState(day) === 'unknown') {
    return { label: 'Fibre', figure: `${figure} / ${t} g`, meter: `Fibre ${figure}, target ${t} g`, end: null, fill: 0 };
  }
  const g = Math.round(day.fibreG);
  return {
    label: 'Fibre',
    figure: `${figure} / ${t} g`,
    meter: `Fibre ${figure} of ${t} g`,
    end: g > t ? `${g - t} g over` : `${t - g} g left`,
    fill: target > 0 ? Math.min(1, day.fibreG / target) : 0,
  };
}

export type GapLine = {
  kcal: number;
  text: 'logged without macros' | 'logged without fibre' | 'logged without macros or fibre';
};

/** What the Macros panel could not count, said once when it is the same food. */
export function gapLines(kcalWithoutMacros: number, day: DayFibre): GapLine[] {
  if (day.sameAsMacros) return [{ kcal: day.fibreUnknownKcal, text: 'logged without macros or fibre' }];
  const lines: GapLine[] = [];
  if (kcalWithoutMacros > 0) lines.push({ kcal: kcalWithoutMacros, text: 'logged without macros' });
  if (day.fibreUnknownKcal > 0) lines.push({ kcal: day.fibreUnknownKcal, text: 'logged without fibre' });
  return lines;
}

/** For lists on one line: "Fibre 8 g", "Fibre at least 8 g" or "Fibre not known". */
export function fibreText(total: TotalFibre): string {
  return `Fibre ${fibreFigure(total)}${fibreState(total) === 'unknown' ? '' : ' g'}`;
}

const dayCount = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** One macro's lines in Macros so far: the daily average against the target, and the days on target. */
export function weekMacroLine(row: WeekMacroSummary['rows'][number], counted: number) {
  return {
    label: MACRO_LABELS[row.key],
    average: `avg ${Math.round(row.average)} g a day of ${Math.round(row.target)} g`,
    onTarget: `on target ${row.onTargetDays} of ${dayCount(counted)}`,
  };
}

/** Fibre's lines in Macros so far. `countedDays` is how many days the other rows count. */
export function weekFibreLine(
  fibre: WeekFibre | null,
  countedDays: number,
): { label: 'Fibre'; average: string; onTarget: string | null } {
  if (fibre === null) {
    return { label: 'Fibre', average: 'Not enough of your food has a fibre figure yet.', onTarget: null };
  }
  const { average, target, atLeast, counted, onTargetDays } = fibre;
  return {
    label: 'Fibre',
    average: `avg ${atLeast ? 'at least ' : ''}${Math.round(average)} g a day of ${target} g`,
    onTarget: `on target ${onTargetDays} of ${dayCount(counted)}${counted < countedDays ? ' with enough known' : ''}`,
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
