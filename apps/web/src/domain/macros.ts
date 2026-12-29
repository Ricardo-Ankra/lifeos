import { logDayFor, type Day } from './dates';
import { fibreState, totalFibre, withoutSmallGap, type TotalFibre } from './fibre';
import { slotHasPassed, type Slot } from './forecast';
import type { Nutrition } from './nutrition';

export type Macros = { proteinG: number; fatG: number; carbsG: number };
export type MacroKey = keyof Macros;
export const MACRO_KEYS: MacroKey[] = ['proteinG', 'fatG', 'carbsG'];

export type MacroFood = {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fibreG: number | null;
  fibreUnknownKcal: number;
};
export type MacroPlanned = { slot: Slot; skipped: boolean; nutrition: Nutrition };
export type MacroDayInput = { day: Day; food: MacroFood[]; planned: MacroPlanned[] };

/** `sameAsMacros`: the food without fibre is exactly the food without macros. */
export type DayFibre = TotalFibre & { sameAsMacros: boolean };

export type DayMacros = {
  day: Day;
  status: 'past' | 'today' | 'future';
  /** Today: food plus planned meals whose slot time has passed. Other days: food plus every live planned meal. */
  eaten: Macros;
  /** Food logged plus every live planned meal, whatever its slot time. */
  committed: Macros;
  /** Calories from food rows that have no macros, so they cannot count towards any macro. */
  kcalWithoutMacros: number;
  /** The fibre of what `eaten` counts, with a gap of a coffee or two already ignored. */
  fibre: DayFibre;
  hasEntries: boolean;
};

const zero = (): Macros => ({ proteinG: 0, fatG: 0, carbsG: 0 });

function add(into: Macros, m: Macros): void {
  for (const k of MACRO_KEYS) into[k] += m[k];
}

/** One thing eaten that day: what is known of its fibre, and whether its macros are known. */
type EatenPart = TotalFibre & { hasMacros: boolean };

function dayFibre(parts: EatenPart[]): DayFibre {
  const total = withoutSmallGap({
    kcal: parts.reduce((a, p) => a + p.kcal, 0),
    fibreG: parts.reduce((a, p) => a + p.fibreG, 0),
    fibreUnknownKcal: parts.reduce((a, p) => a + p.fibreUnknownKcal, 0),
  });
  // Entry by entry: two sums could agree and still be about different food.
  const matches = (p: EatenPart) => p.kcal <= 0 || fibreState(p) === (p.hasMacros ? 'complete' : 'unknown');
  return { ...total, sameAsMacros: total.fibreUnknownKcal > 0 && parts.every(matches) };
}

export function computeDayMacros(days: MacroDayInput[], now: Date): DayMacros[] {
  const today = logDayFor(now);
  return days.map((d) => {
    const status: DayMacros['status'] = d.day < today ? 'past' : d.day === today ? 'today' : 'future';
    const foodMacros = zero();
    let kcalWithoutMacros = 0;
    const parts: EatenPart[] = [];
    for (const f of d.food) {
      const hasMacros = f.proteinG !== null && f.carbsG !== null && f.fatG !== null;
      parts.push({ kcal: f.kcal, ...totalFibre(f), hasMacros });
      if (f.proteinG === null || f.carbsG === null || f.fatG === null) {
        kcalWithoutMacros += f.kcal;
      } else {
        add(foodMacros, { proteinG: f.proteinG, fatG: f.fatG, carbsG: f.carbsG });
      }
    }
    const live = d.planned.filter((p) => !p.skipped);
    const eaten = { ...foodMacros };
    const committed = { ...foodMacros };
    for (const p of live) {
      const m = { proteinG: p.nutrition.proteinG, fatG: p.nutrition.fatG, carbsG: p.nutrition.carbsG };
      add(committed, m);
      if (status !== 'today' || slotHasPassed(p.slot, now)) {
        add(eaten, m);
        const { kcal, fibreG, fibreUnknownKcal } = p.nutrition;
        parts.push({ kcal, fibreG, fibreUnknownKcal, hasMacros: true });
      }
    }
    return {
      day: d.day,
      status,
      eaten,
      committed,
      kcalWithoutMacros,
      fibre: dayFibre(parts),
      hasEntries: d.food.length > 0 || live.length > 0,
    };
  });
}

/** Protein counts from 90% of the target upwards; fat and carbs within 15% either side. */
export function onTarget(key: MacroKey, eaten: number, target: number): boolean {
  if (key === 'proteinG') return eaten >= target * 0.9;
  return Math.abs(eaten - target) <= target * 0.15;
}

/** Fibre over the week's days with enough known. `atLeast`: some food on those days had no figure. */
export type WeekFibre = { counted: number; average: number; target: number; onTargetDays: number; atLeast: boolean };

export type WeekMacroSummary = {
  counted: Day[];
  empty: Day[];
  rows: { key: MacroKey; average: number; target: number; onTargetDays: number }[];
  /** Null when no day has enough known. */
  fibre: WeekFibre | null;
};

/** Fibre counts from 90% of the target upwards, as protein does. */
export const fibreOnTarget = (fibreG: number, target: number) => fibreG >= target * 0.9;

/** A day counts when at least half its calories have a figure; below that its fibre says little. */
function weekFibre(days: DayFibre[], target: number): WeekFibre | null {
  const known = days.filter((d) => d.fibreUnknownKcal <= d.kcal / 2);
  if (known.length === 0) return null;
  return {
    counted: known.length,
    average: known.reduce((a, d) => a + d.fibreG, 0) / known.length,
    target,
    onTargetDays: known.filter((d) => fibreOnTarget(d.fibreG, target)).length,
    atLeast: known.some((d) => d.fibreUnknownKcal > 0),
  };
}

/** `targets` holds each day's own targets, in the order of `days`. A row shows the counted days' average. */
export function weekMacroSummary(days: DayMacros[], targets: Macros[], fibreTarget: number): WeekMacroSummary {
  const sofar = days.map((d, i) => ({ ...d, target: targets[i] })).filter((d) => d.status !== 'future');
  const counted = sofar.filter((d) => d.hasEntries);
  const empty = sofar.filter((d) => !d.hasEntries);
  return {
    counted: counted.map((d) => d.day),
    empty: empty.map((d) => d.day),
    rows: MACRO_KEYS.map((key) => ({
      key,
      average: counted.length === 0 ? 0 : counted.reduce((a, d) => a + d.eaten[key], 0) / counted.length,
      target: counted.length === 0 ? targets[0][key] : counted.reduce((a, d) => a + d.target[key], 0) / counted.length,
      onTargetDays: counted.filter((d) => onTarget(key, d.eaten[key], d.target[key])).length,
    })),
    fibre: weekFibre(counted.map((d) => d.fibre), fibreTarget),
  };
}
