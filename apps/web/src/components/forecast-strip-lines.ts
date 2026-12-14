import { formatEnergy, kcalToKj, type EnergyUnit } from '@/domain/energy';
import { splitShortfall, type WeekForecast } from '@/domain/forecast';

export type StripLine = { label: string; text: string };

const GAP = '   ';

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

/** Notes about days that were counted on assumptions, for Today and Progress. */
export function dayFlagNotes(f: WeekForecast): string[] {
  const noFood = f.days.filter((d) => d.flags.includes('neutral')).length;
  const unconfirmed = f.days.filter((d) => d.flags.includes('unconfirmed')).length;
  const notes: string[] = [];
  if (noFood > 0) {
    notes.push(
      noFood === 1
        ? '1 day has no food logged and is counted at your target.'
        : `${noFood} days have no food logged and are counted at your target.`,
    );
  }
  if (unconfirmed > 0) {
    notes.push(
      unconfirmed === 1
        ? "1 day has meals you haven't confirmed."
        : `${unconfirmed} days have meals you haven't confirmed.`,
    );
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

/** Remaining intake as an estimate. The sign is decided on the rounded figure in the owner's unit. */
export function remainingText(remainingKcal: number, unit: EnergyUnit): string {
  const inUnit = unit === 'kj' ? kcalToKj(remainingKcal) : remainingKcal;
  const rounded = Math.round(inUnit / 10) * 10;
  if (rounded < 0) return `over by about ${formatEnergy(-remainingKcal, unit, 10)}`;
  return `about ${formatEnergy(Math.max(0, remainingKcal), unit, 10)}`;
}
