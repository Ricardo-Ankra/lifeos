import { formatEnergy, kcalToKj, type EnergyUnit } from '@/domain/energy';
import { splitShortfall, type WeekForecast } from '@/domain/forecast';

export type StripLine = { label: string; text: string };

export const STRIP_GAP = '   ';
const GAP = STRIP_GAP;

/** A rounded-to-10 figure with no unit, always positive. */
function figure(kcal: number, unit: EnergyUnit): string {
  return formatEnergy(Math.abs(kcal), unit, 10).replace(/ (kcal|kJ)$/, '');
}

/** A deficit as the strip shows it: "-3,900" for a deficit, "+200" for a surplus, "0" for none. */
export function signedDeficit(kcal: number, unit: EnergyUnit): string {
  const n = figure(kcal, unit);
  if (n === '0') return '0';
  return kcal > 0 ? `-${n}` : `+${n}`;
}

function withUnit(kcal: number, unit: EnergyUnit): string {
  return formatEnergy(kcal, unit, 10);
}

function gapText(gap: number, unit: EnergyUnit): string {
  const n = figure(gap, unit);
  if (Math.abs(gap) < 50 || n === '0') return 'on pace';
  return gap < 0 ? `${n} ahead` : `${n} behind`;
}

function daysText(remainingDays: number): string {
  const rounded = Math.round(remainingDays * 2) / 2;
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

/**
 * The three strip lines (spec 7.2). `todayIndex` is the position of today in the week,
 * or -1 for a week with no today (past or future).
 */
export function forecastStripLines(f: WeekForecast, unit: EnergyUnit, todayIndex: number): StripLine[] {
  const isPast = todayIndex < 0 && f.perDayNeeded === null;
  const header = todayIndex >= 0 ? `Day ${todayIndex + 1} of 7` : isPast ? 'Week done' : 'Week ahead';
  const target = signedDeficit(f.targetDeficit, unit);
  const unitName = unit === 'kj' ? 'kJ' : 'kcal';

  let third: StripLine;
  if (isPast) {
    third = { label: 'Final', text: `${signedDeficit(f.soFar, unit)} of ${target}` };
  } else if (f.perDayNeeded === null || f.recommendedIntake === null) {
    third = { label: 'To finish', text: 'The week closes tonight.' };
  } else if (f.floorBinds) {
    third = {
      label: 'To finish',
      text: `eat ${withUnit(f.recommendedIntake, unit)} a day (your minimum). That leaves ${withUnit(f.shortfall, unit)} short this week.`,
    };
  } else if (f.perDayNeeded <= 0) {
    third = {
      label: 'To finish',
      text: `Eat about ${withUnit(f.recommendedIntake, unit)} a day and you'll still hit the target.`,
    };
  } else {
    third = {
      label: 'To finish',
      text: `${signedDeficit(f.perDayNeeded, unit)} a day for ${daysText(f.remainingDays)}${GAP}(eat about ${withUnit(f.recommendedIntake, unit)} a day)`,
    };
  }

  return [
    { label: 'This week', text: `target ${target} ${unitName}${GAP}${header}` },
    {
      label: 'So far',
      text: `${signedDeficit(f.soFar, unit)}  (pace ${signedDeficit(f.pace, unit)})${GAP}${gapText(f.gap, unit)}`,
    },
    third,
  ];
}

/**
 * Where the week lands if the rest goes as planned: days ahead count their planned meals,
 * or the daily target where nothing is planned. Left out once under half a day is left.
 */
export function projectedLine(f: WeekForecast, unit: EnergyUnit): StripLine | null {
  if (f.remainingDays < 0.5) return null;
  return { label: 'Projected', text: `${signedDeficit(f.projected, unit)} of ${signedDeficit(f.targetDeficit, unit)}` };
}

/**
 * The result line for a finished week on Progress. Days with no food are counted at the
 * target, so a week made only of those has no real final figure to show.
 */
export function pastWeekText(f: WeekForecast, unit: EnergyUnit): string {
  const neutral = f.days.filter((d) => d.flags.includes('neutral')).length;
  if (neutral === f.days.length) return 'No food logged';
  const final = `Final ${signedDeficit(f.soFar, unit)} of ${signedDeficit(f.targetDeficit, unit)}`;
  if (neutral === 0) return final;
  return `${final} (${neutral} ${neutral === 1 ? 'day' : 'days'} counted at target)`;
}

export type DayNote = { text: string; href: string | null };

/**
 * Notes about days that were counted on assumptions, for Today and Progress. The note about
 * unconfirmed meals links to the first such day on the Week tab.
 */
export function dayFlagNotes(f: WeekForecast): DayNote[] {
  const noFood = f.days.filter((d) => d.flags.includes('neutral')).length;
  const unconfirmedDays = f.days.filter((d) => d.flags.includes('unconfirmed'));
  const notes: DayNote[] = [];
  if (noFood > 0) {
    notes.push({
      text:
        noFood === 1
          ? '1 day has no food logged and is counted at your target.'
          : `${noFood} days have no food logged and are counted at your target.`,
      href: null,
    });
  }
  if (unconfirmedDays.length > 0) {
    notes.push({
      text:
        unconfirmedDays.length === 1
          ? "1 day has meals you haven't confirmed."
          : `${unconfirmedDays.length} days have meals you haven't confirmed.`,
      href: `/week?start=${f.days[0].day}&day=${unconfirmedDays[0].day}`,
    });
  }
  return notes;
}

/**
 * What the carry button would move into next week: the shortfall less anything already
 * carried in (the rest is dropped), matching `carryShortfall`. `label` is the figure
 * rounded to 10 in the owner's unit, or null when there is nothing worth carrying.
 */
export function carryOffer(
  f: WeekForecast,
  carryInKcal: number,
  unit: EnergyUnit,
): { label: string; carriedKcal: number } | null {
  if (!f.floorBinds || f.shortfall <= 0) return null;
  const carriedKcal = Math.round(splitShortfall(f.shortfall, carryInKcal).carryable);
  const label = figure(carriedKcal, unit);
  return label === '0' ? null : { label, carriedKcal };
}

export type RemainingParts = { over: boolean; prefix: string; figure: string; unitName: string };

/** Remaining intake split for display. The sign is decided on the rounded figure in the owner's unit. */
export function remainingParts(remainingKcal: number, unit: EnergyUnit): RemainingParts {
  const inUnit = unit === 'kj' ? kcalToKj(remainingKcal) : remainingKcal;
  const over = Math.round(inUnit / 10) * 10 < 0;
  const unitName = unit === 'kj' ? 'kJ' : 'kcal';
  const figure = formatEnergy(over ? -remainingKcal : Math.max(0, remainingKcal), unit, 10).replace(/ (kcal|kJ)$/, '');
  return { over, prefix: over ? 'over by about' : 'about', figure, unitName };
}

/** Remaining intake as an estimate, such as "about 640 kcal" or "over by about 120 kcal". */
export function remainingText(remainingKcal: number, unit: EnergyUnit): string {
  const p = remainingParts(remainingKcal, unit);
  return `${p.prefix} ${p.figure} ${p.unitName}`;
}

export type WeekStatus = { tone: 'ahead' | 'behind'; text: string; day: string };

/** The week in a few words for the status pill: how far off pace, and which day it is. */
export function weekStatus(f: WeekForecast, unit: EnergyUnit, todayIndex: number): WeekStatus {
  const isPast = todayIndex < 0 && f.perDayNeeded === null;
  const day = todayIndex >= 0 ? `Day ${todayIndex + 1} of 7` : isPast ? 'Week done' : 'Week ahead';
  // Where the week lands outranks pace: a week the minimum cannot let reach the target is short.
  if (!isPast && f.floorBinds && f.shortfall > 0 && figure(f.shortfall, unit) !== '0') {
    return { tone: 'behind', text: `${figure(f.shortfall, unit)} short this week`, day };
  }
  const gap = gapText(f.gap, unit);
  if (gap.endsWith('behind')) return { tone: 'behind', text: `${gap} pace`, day };
  return { tone: 'ahead', text: gap.endsWith('ahead') ? `${gap} of pace` : gap, day };
}

export type DayCell = { day: string; name: string; status: 'past' | 'today' | 'future'; value: string };

const shortDayName = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', timeZone: 'UTC' });

/** One cell per day for the week strip: the deficit for days gone, "Today", and blanks ahead. */
export function weekDayCells(f: WeekForecast, unit: EnergyUnit): DayCell[] {
  return f.days.map((d) => ({
    day: d.day,
    name: shortDayName.format(new Date(`${d.day}T00:00:00Z`)).replace('.', ''),
    status: d.status,
    value: d.status === 'past' ? signedDeficit(d.deficit, unit) : d.status === 'today' ? 'Today' : '',
  }));
}
